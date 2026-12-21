import type {BarReportDay} from "@/domain/bar-report-daily";
import styles from "./bar-daily.module.css";

const calendar=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:"UTC"});
const pesos=new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN",minimumFractionDigits:0,maximumFractionDigits:2});
const amount=(n:number|null)=>n===null?"—":pesos.format(n);
const labels=["Net sales","Goal","Reached","Left to sell","Gross","Discounts","Orders","Items","Avg. order"];
function fields(row:BarReportDay){
  return [amount(row.netSales),amount(row.goal),row.reachedPct===null?"—":row.reachedPct+"%",amount(row.remaining),
    amount(row.grossSales),amount(row.discounts),row.finishedOrders??"—",row.itemsSold??"—",amount(row.averageOrder)];
}
export function dailyCopy(rows:BarReportDay[]){
  return ["Daily summary · MXN",...rows.map(row=>[row.weekday+" "+row.date,row.sourceState,...fields(row).map((value,i)=>labels[i]+" "+value)].join(" · "))].join("\n");
}
export function BarDailySummary({rows}:{rows:BarReportDay[]}){
  if(!rows.length)return null;
  return <section className={`report-section ${styles.section}`} aria-label="Daily summary">
    <h4>Daily summary</h4>
    <p className="policy">Net sales against each day’s goal in MXN. For past dates, “Left to sell” shows the shortfall.</p>
    <table className={styles.table} aria-label="Daily bar results">
      <thead><tr><th scope="col">Date</th>{labels.map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.map(row=><tr key={row.date}>
        <th scope="row">{row.weekday} {calendar.format(new Date(row.date+"T12:00:00Z"))}<small>{row.date.slice(0,4)} · {row.sourceState}</small></th>
        {fields(row).map((value,i)=><td key={labels[i]} data-label={labels[i]}>{value}</td>)}
      </tr>)}</tbody>
    </table>
  </section>;
}
