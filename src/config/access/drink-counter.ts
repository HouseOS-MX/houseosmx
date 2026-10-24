/** Only the existing aggregate selector is eligible for game-only authority. */
export function isDrinkCounterCountryRequest(request:Request){
 const query=new URL(request.url).searchParams;
 return query.getAll('view').length===1&&query.get('view')==='retained'
  &&query.getAll('projection').length===1&&query.get('projection')==='country-context'
  &&[...query.keys()].every(key=>key==='view'||key==='projection');
}
