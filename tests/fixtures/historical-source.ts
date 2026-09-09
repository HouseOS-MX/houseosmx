// Synthetic reviewed-layout fixture. Never commit the private financial CSV.
export function historicalFixture(change?:(rows:string[][])=>void){
 const rows=Array.from({length:57},()=>Array(57).fill(''));
 rows[0][0]='Ingresos recepción';rows[0][32]='Ingresos bar';rows[1][2]='Terminal Mercado Pago';rows[1][33]='iZettle';
 Object.assign(rows[2],{0:'16 January',1:'$0.00',2:'$100.00',3:'$25.00',5:'$0.00',6:'$97.00',10:'$122.00',32:'16 enero',33:'$80.00',34:'$78.00',36:'$20.00'});
 Object.assign(rows[3],{12:'16 enero',13:'Synthetic, "expense"',14:'$10.00'});
 change?.(rows);
 return Buffer.from('\uFEFF'+rows.map(r=>r.map(c=>'"'+c.replaceAll('"','""')+'"').join(',')).join('\r\n')).toString('base64');
}
export const historicalInput=(rawBase64=historicalFixture())=>({rawBase64,filename:'synthetic.csv',year:2025,currency:'MXN',propertyId:'8335835769864192',actor:{id:'synthetic',name:'Synthetic controller'}});
