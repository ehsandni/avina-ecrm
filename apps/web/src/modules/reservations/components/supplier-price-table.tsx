import type { ReservationFormIntake } from '../model/reservation-form';
import { supplierPriceTableData } from '../model/supplier-form-prices';
import { supplierPriceWidths } from '../model/supplier-form-layout';
import styles from './reservation-form-sheet.module.css';
export function SupplierPriceTable({
  intake,
  number = '06',
}: {
  intake: ReservationFormIntake;
  number?: string;
}) {
  const data = supplierPriceTableData(intake);
  const widths = supplierPriceWidths(data.headers.length);
  return (
    <>
      <div className={styles.heading}>
        <b>{number}</b>
        <strong>PRICES</strong>
        <span>Supplier quotation</span>
      </div>
      <table className={styles.table}>
        {widths.length > 0 && (
          <colgroup>
            {widths.map((width, i) => (
              <col key={i} style={{ width: `${width}%` }} />
            ))}
          </colgroup>
        )}
        <thead>
          <tr>
            {data.headers.map((header) => (
              <th key={header}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((value, index) => (
                <td key={index} dir="ltr">
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
