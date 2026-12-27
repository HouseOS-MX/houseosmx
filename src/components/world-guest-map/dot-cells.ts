// SVG patterns repeat every five units. A whole tile contains the circle even
// at the largest animated radius. Sample land at the center of each tile.
export const dotPitch=5;
const pitch=dotPitch,half=pitch/2,columns=900/pitch,rows=390/pitch;
type Shape={code:string;path:string;anchor:readonly number[]};
const firstCenter=(edge:number)=>Math.max(0,Math.ceil((edge-half)/pitch));

export function prepareDotGrid(countries:readonly Shape[]){
 const land=new Array<string|undefined>(columns*rows);
 const subgrid:Shape[]=[];
 for(const country of countries){
  const crossings=new Map<number,number[]>();
  // The bundled polygons contain absolute M/L coordinates and closed rings.
  for(const ring of country.path.split("Z")){
   if(!ring)continue;
   const points=ring.slice(1).split("L").map(pair=>pair.split(",").map(Number));
   let [ax,ay]=points[points.length-1];
   for(const [bx,by] of points){
    const stop=Math.min(rows,firstCenter(Math.max(ay,by)));
    for(let row=firstCenter(Math.min(ay,by));row<stop;row++){
     const x=ax+(row*pitch+half-ay)*(bx-ax)/(by-ay);
     if(!crossings.has(row))crossings.set(row,[]);
     crossings.get(row)!.push(x);
    }
    ax=bx;ay=by;
   }
  }
  // Pair crossings across all rings so lakes and enclaves remain open.
  let found=false;
  for(const [row,xs] of crossings){
   xs.sort((a,b)=>a-b);
   for(let i=1;i<xs.length;i+=2){
    const stop=Math.min(columns,firstCenter(xs[i]));
    for(let col=firstCenter(xs[i-1]);col<stop;col++){
     const index=row*columns+col;
     if(!land[index]){land[index]=country.code;found=true;}
    }
   }
  }
  if(!found)subgrid.push(country);
 }
 return (represented:ReadonlySet<string>)=>{
  const cells=land.slice();
  // A tiny represented territory can fall between centers. Share one green
  // grid point at its anchor, retaining separate true outlines and tap targets.
  for(const {code,anchor:[x,y]} of subgrid){
   if(!represented.has(code)||x<0||x>=900||y<0||y>=390)continue;
   const index=Math.floor(y/pitch)*columns+Math.floor(x/pitch);
   const owner=cells[index];
   if(!owner||!represented.has(owner))cells[index]=code;
  }
  const paths=new Map<string,string>();
  // Merge adjacent tiles into horizontal runs, not thousands of SVG nodes.
  for(let row=0;row<rows;row++){
   for(let col=0;col<columns;){
    const start=col,code=cells[row*columns+col++];
    if(!code)continue;
    while(col<columns&&cells[row*columns+col]===code)col++;
    paths.set(code,(paths.get(code)??"")+`M${start*pitch},${row*pitch}H${col*pitch}v${pitch}H${start*pitch}Z`);
   }
  }
  return paths;
 };
}
