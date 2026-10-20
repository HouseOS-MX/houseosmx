import type {WorldGuestMapSummary} from "@/components/WorldGuestMap";

// Aggregate-only sample observed in the existing Owner Overview on 2026-10-19.
// No individual guest identity or provider credentials are included.
export const worldGuestMapSample:WorldGuestMapSummary={countries:[
 {code:"GB",name:"United Kingdom",count:18},{code:"US",name:"United States",count:14},
 {code:"AU",name:"Australia",count:13},{code:"DE",name:"Germany",count:8},
 {code:"CA",name:"Canada",count:6},{code:"FR",name:"France",count:5},
 {code:"IT",name:"Italy",count:2},{code:"SE",name:"Sweden",count:2},
 {code:"AT",name:"Austria",count:1},{code:"BR",name:"Brazil",count:1},
 {code:"CO",name:"Colombia",count:1},{code:"GT",name:"Guatemala",count:1},
 {code:"IN",name:"India",count:1},{code:"IE",name:"Ireland",count:1},
 {code:"IL",name:"Israel",count:1},{code:"MX",name:"Mexico",count:1},
 {code:"NL",name:"Netherlands",count:1},{code:"NZ",name:"New Zealand",count:1},
 {code:"NO",name:"Norway",count:1},{code:"PR",name:"Puerto Rico",count:1},
 {code:"CH",name:"Switzerland",count:1}
],representedGuests:81,totalGuests:89,uniqueCountries:21,unknownGuests:8};
