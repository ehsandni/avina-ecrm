import { expect, it } from 'vitest';
import { hotelDraftContent, restoreHotelDraft } from './use-hotel-drafts';
import { buildStayTotals } from './stay-total-rates';
import type { GridRow } from './packs-workspace';

it('restores only the matching hotel after a fresh form, including all room prices and currency',()=>{
 const blank = {
   hotel:{id:'hotel-a',name:'Test A'},selected:false,inCityList:true,base:'',currency:'USD',broker:null,factors:{},
   roomRates:['sea','land'].map(roomTypeId=>({roomTypeId,roomTypeName:roomTypeId,factor:'1',maxAdults:'2',maxChildren2To6:'0',maxChildren6To12:'0',maxInfants:'0'})),
 } as GridRow;
 const roomRates=blank.roomRates.map((room,i)=>({...room,occupancyRates:buildStayTotals({DBL:i?'140':'105',SNG:'210'},'EUR','2026-12-14','2026-12-31')!}));
 const content=hotelDraftContent({...blank,selected:true,base:'1',currency:'EUR',roomRates});
 const draft=JSON.parse(JSON.stringify({version:1,hotelId:blank.hotel.id,content}));
 const other={...blank,hotel:{id:'hotel-b',name:'Test B'}};
 const restored=restoreHotelDraft(blank,draft);
 expect(restored.selected).toBe(true);
 expect(restored.currency).toBe('EUR');
 expect(restored.roomRates).toEqual(roomRates);
 expect(restoreHotelDraft(other,draft)).toBe(other);
 expect(restoreHotelDraft({...blank,inCityList:false},draft).selected).toBe(false);
});
