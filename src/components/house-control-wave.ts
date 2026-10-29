/** Presentation geometry from the approved connected-heartbeat reference. */
const beat = [[0,0],[.1,0],[.13,.1],[.17,0],[.28,0],[.315,-.16],[.34,1],[.375,-.38],[.415,0],[.5,0],[.57,.22],[.64,0],[1,0]];

export function controlWaveGeometry(width:number, elapsed:number){
  const compact=width<430, height=compact?160:220, radius=compact?50:76;
  const cx=radius+8, cy=height/2, start=cx+radius, flat=14;
  const wavelength=compact?116:190, travel=elapsed*(compact?.08:.1), amplitude=compact?35:46;
  let path=`M${start},${cy} L${start+flat},${cy}`;
  for(let x=start+flat+2;x<=width-4;x+=2){
    const distance=x-start-flat;
    // Subtracting travel advances each peak to the right as elapsed time increases.
    const phase=((distance-travel)%wavelength+wavelength)%wavelength/wavelength;
    const index=beat.findIndex(point=>point[0]>=phase), right=beat[Math.max(1,index)], left=beat[Math.max(0,index-1)];
    const value=left[1]+(right[1]-left[1])*(phase-left[0])/(right[0]-left[0]);
    path+=` L${x},${(cy-amplitude*Math.min(1,distance/24)*value).toFixed(2)}`;
  }
  return {width,height,radius,cx,cy,path};
}
