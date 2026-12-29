const { createDatabaseClient, Prisma } = require('/workspace/packages/database/dist');
const C = require('/workspace/packages/contracts/dist');
const { PackageTourPricingService } = require('/workspace/apps/api/dist/package-pricing/package-tour-pricing.service');
const { rebaseHotelDraft } = require('/workspace/apps/api/dist/package-pricing/hotel-rate-draft-rebase');
const {randomUUID}=require('node:crypto');
const db=createDatabaseClient();
const day=d=>d.toISOString().slice(0,10);
const money=s=>{const [w,f='']=String(s).split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'))};
const key=(h,r,c)=>JSON.stringify([h,r,c]);
function batch(b){
 return {id:b.id,branchId:b.branchId,cityId:b.cityId,currencyCode:b.currency,method:b.method,checkIn:day(b.checkIn),checkOut:day(b.checkOut),rows:b.rows.map(r=>({...r,brokerId:r.registeredBrokerId??r.brokerId,basePerNight:r.base.toString(),currencyCode:r.currency,roomRates:r.roomRates.map(room=>({...room,factor:room.factor.toString(),occupancyRates:room.occupancyRates??[]}))}))};
}
function baselines(b,draft,grid){
 const zero={amount:'0',currencyCode:'EUR'};
 return new Map(b.rows.flatMap(row=>(draft.selectedRoomKeys?C.buildHotelOnlyPackageCompositions:C.buildHotelPackageTable)({
 row:C.hotelRateInEur(row,b.currencyCode,draft.usdPerEur),...C.packageHotelStay(grid,row.batchId||b.id),currencyCode:b.currencyCode,
 calculation:{adjustment:{direction:'increase',mode:'percent',value:'0'},adultFlight:zero,childFlight:zero,businessUplift:zero,businessCabin:false,commissionPercent:'0'},
 }).flatMap(p=>p.currencyAmounts.map(part=>[key(row.id,p.roomCode,part.currencyCode),part.sale]))));
}
(async()=>{
 const ids=await db.$queryRawUnsafe('SELECT d.id, next.id AS target FROM "PackagePricingTourDraft" d JOIN reservation_hotel_rate_batches b ON b.id=d."batchId" JOIN reservation_hotel_rate_packs p ON p.id=b."packId" JOIN reservation_hotel_rate_batches next ON next."packId"=p.id AND next.version=p."currentVersion" JOIN master_cities c ON c.id=b."cityId" WHERE c."englishName"=\'ANTALYA\' AND b.version<p."currentVersion" AND p."archivedAt" IS NULL AND b."checkIn">CURRENT_DATE AND next."createdAt">=\'2026-12-29 08:15:00+00\' AND next."createdAt"<\'2026-12-29 08:17:00+00\' ORDER BY d.id');
 const plans=[];
 for(const item of ids){
 const prior=await db.packagePricingTourDraft.findUnique({where:{id:item.id},include:{adjustments:true,tour:true,batch:{include:{rows:{include:{roomRates:true}}}},publications:{orderBy:{publishedAt:'desc'},take:1,include:{roomPrices:true}}}});
 const current=await db.reservationHotelRateBatch.findUnique({where:{id:item.target},include:{rows:{include:{roomRates:true}}}});
 if(await db.packagePricingTourDraft.findUnique({where:{tourDepartureId_batchId:{tourDepartureId:prior.tourDepartureId,batchId:current.id}}}))continue;
 const publication=prior.publications[0];
 if(!publication||publication.draftVersion!==prior.version)throw Error('Published version mismatch '+prior.id);
 const dto=PackageTourPricingService.prototype.toDraft.call({},prior);
 if(dto.adjustments.length)throw Error('Non-zero row rule requires separate verification');
 const references=[...(dto.selectedHotelRateIds??[]),...(dto.roomSaleOverrides??[]).map(s=>s.hotelRateId)];
 const oldSources=await db.reservationHotelRateBatch.findMany({where:{branchId:prior.branchId,OR:[{id:prior.batch.id},{rows:{some:{id:{in:references}}}}]},include:{rows:{include:{roomRates:true}},pack:true}});
 const newSources=[];
 const successors=new Map();
 for(const source of oldSources){
  const nextSource=source.packId?await db.reservationHotelRateBatch.findUnique({where:{packId_version:{packId:source.packId,version:source.pack.currentVersion}},include:{rows:{include:{roomRates:true}}}}):source;
  if(nextSource)successors.set(source.id,nextSource.id);
  if(nextSource&&!source.pack?.archivedAt&&!newSources.some(s=>s.id===nextSource.id))newSources.push(nextSource);
 }
 const oldBatches=oldSources.map(batch), newBatches=newSources.map(batch);
 const previous={...batch(prior.batch),rows:oldBatches.flatMap(b=>b.rows)},next={...batch(current),rows:newBatches.flatMap(b=>b.rows)};
 const grid={tour:{startsOn:day(prior.tour.startsOn),endsOn:day(prior.tour.endsOn),package:{}},purchaseBatches:newBatches};
 const base=baselines(previous,dto,{...grid,purchaseBatches:oldBatches});
 const pub=new Map(publication.roomPrices.flatMap(p=>(p.currencyAmounts??[]).map(part=>[key(p.hotelRateId,p.roomCode,part.currencyCode),part])));
 for(const sale of dto.roomSaleOverrides??[]){
 const k=key(sale.hotelRateId,sale.roomCode,sale.currencyCode),p=pub.get(k);
 if(!p||money(p.sale)!==money(sale.amount))throw Error('Published sale mismatch '+k);
 if(base.get(k)===undefined||p.purchase===null||money(base.get(k))!==money(p.purchase)){ console.log(JSON.stringify({grid: grid.tour, old:[previous.checkIn,previous.checkOut], next:[next.checkIn,next.checkOut], keys:[...base.keys()].filter(x=>x.includes(sale.hotelRateId))})); throw Error('Published purchase mismatch '+k+' recomputed='+base.get(k)+' published='+p.purchase); }
 }
 const restored=rebaseHotelDraft(dto,previous,next,grid,oldBatches,successors);
 if(!restored.roomSaleOverrides.length)throw Error('No matching rooms '+prior.id);
 const missing = dto.roomSaleOverrides.filter(sale => { const row=previous.rows.find(r=>r.id===sale.hotelRateId); const candidate=next.rows.find(r=>r.hotelId===row.hotelId&&r.brokerId===row.brokerId&&r.batchId===successors.get(row.batchId)); return !candidate||!restored.roomSaleOverrides.some(s=>s.hotelRateId===candidate.id&&s.roomCode===sale.roomCode&&s.currencyCode===sale.currencyCode); }).map(sale=>{const row=previous.rows.find(r=>r.id===sale.hotelRateId);return row.hotelName+' / '+(C.packageRoomIdentity(sale.roomCode)?.roomTypeId??sale.roomCode)}); console.log(JSON.stringify({source:prior.id,unavailable:[...new Set(missing)]})); plans.push({prior,current,restored});
 }
 console.log(JSON.stringify({mode:process.argv[2],drafts:plans.length,items:plans.map(p=>({source:p.prior.id,target:p.current.id,from:p.prior.roomSaleOverrides.length,to:p.restored.roomSaleOverrides.length}))}));
 if(process.argv[2]!=='apply')return;
 if(plans.length!==7)throw Error('Expected exactly seven Antalya drafts');
 await db.$transaction(async tx=>{
 for(const {prior,current,restored} of plans){
 const old=await tx.packagePricingTourDraft.findUnique({where:{id:prior.id}});
 const pack=await tx.reservationHotelRatePack.findUnique({where:{id:current.packId}});
 if(old.version!==prior.version||pack.currentVersion!==current.version)throw Error('Concurrent edit');
 const data={...old};
 delete data.id;data.id=randomUUID();data.batchId=current.id;data.version=1;data.createdAt=new Date();data.updatedAt=new Date();
 for(const f of ['hotelCombinations','rialConversion','priceFields','selectedRoomKeys','roomSaleOverrides','hotelEvent','selectedHotelRateIds'])data[f]=data[f]===null?Prisma.DbNull:data[f];
 data.roomSaleOverrides=restored.roomSaleOverrides;data.selectedRoomKeys=restored.selectedRoomKeys??Prisma.DbNull;data.selectedHotelRateIds=restored.selectedHotelRateIds;data.hotelEvent=restored.hotelEvent??Prisma.DbNull;
 const created=await tx.packagePricingTourDraft.create({data});
 await tx.auditEvent.create({data:{action:'package_pricing.rate_import.recovery',entityType:'PackagePricingTourDraft',entityId:created.id,outcome:'SUCCESS',metadata:{sourceDraftId:prior.id,sourcePublicationId:prior.publications[0].id,oldBatchId:prior.batchId,newBatchId:current.id,matchedOverrides:restored.roomSaleOverrides.length,verification:'published_sale_and_purchase_exact_match'}}});
 }
 },{timeout:60000});
 console.log('RECOVERED '+plans.length);
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>db.$disconnect());
