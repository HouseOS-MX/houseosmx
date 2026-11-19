import type {ExpenseCategory} from '@/domain/types';

/** Presentation only. Saved treatment controls inclusion; this map never changes
 * recognition, business allocation, amounts, categories, or the expense ledger.
 * Public guidance: hftp.org/downloads/documents/usali/usali12_presentation.pdf
 * fasb.org projects/recently-completed-projects/disaggregation-income-statement-expenses
 * sec.gov/about/reports-publications/investorpubsbegfinstmtguide
 * USALI operating guidance is not an external-GAAP compliance certification. */
export const incomeStatementMappingVersion='US_LENDER_HOSPITALITY_2026_11_19_V1';
export type StatementCostLine='SERVICES'|'PAYROLL'|'RENT'|'ADMIN'|'MARKETING'|'TECHNOLOGY'|'UTILITIES'|'MAINTENANCE'|'INSURANCE_LICENSES'|'BAR_OPERATING'|'INTEREST'|'PENDING';
type Definition={level1:string;level2:string;leaves:string[];line:StatementCostLine;hospitality:string;review?:string};
const definitions:Definition[]=[
 {level1:'Operations',level2:'Staff Costs',leaves:['Reception Staff Wages','Cleaning Staff Wages','Management/Supervisory Staff Salaries','Maintenance Staff Wages','Bar Staff Wages','Payroll Taxes & Benefits'],line:'PAYROLL',hospitality:'Payroll · departmental / shared allocation review',review:'Recorded payroll and benefits retain their saved P&L treatment. Direct service versus overhead allocation is not inferred; no wages are counted in both.'},
 {level1:'Operations',level2:'Staff Costs',leaves:['Staff Training & Development','Travel','Entertainment','Meals'],line:'ADMIN',hospitality:'Administration & general · staff support'},
 {level1:'Operations',level2:'Guest Services',leaves:['Refunds'],line:'PENDING',hospitality:'Guest services · revenue reconciliation',review:'Reconcile refund treatment with net revenue before choosing contra-revenue or expense presentation. No saved amount is removed.'},
 {level1:'Operations',level2:'Guest Services',leaves:['Guest Activities & Entertainment'],line:'SERVICES',hospitality:'Guest programming · recorded services'},
 {level1:'Operations',level2:'Guest Services',leaves:['Toiletries & Consumables','Linens & Towels','Welcome Amenities','First Aid Supplies'],line:'PENDING',hospitality:'Rooms / guest supplies · recognition review',review:'A saved P&L expense is retained, but purchases, consumption and any asset treatment need Accounting allocation; no cost of sales is inferred.'},
 {level1:'Operations',level2:'Utilities and Services',leaves:['Electricity','Gas','Water & Sewer','Waste Management/Garbage Collection'],line:'UTILITIES',hospitality:'Energy, water & waste'},
 {level1:'Operations',level2:'Utilities and Services',leaves:['Internet & Wi-Fi Service'],line:'TECHNOLOGY',hospitality:'Information & telecommunications'},
 {level1:'Operations',level2:'Cleaning Housekeeping',leaves:['Cleaning Supplies'],line:'PENDING',hospitality:'Housekeeping supplies · consumption review',review:'Saved P&L cost retained; a purchase is not automatically measured consumption.'},
 {level1:'Operations',level2:'Cleaning Housekeeping',leaves:['External Laundry Service Fees'],line:'SERVICES',hospitality:'Housekeeping · external laundry services'},
 {level1:'Operations',level2:'Cleaning Housekeeping',leaves:['Cleaning Equipment Maintenance/Rental'],line:'PENDING',hospitality:'Housekeeping equipment · allocation review',review:'The combined maintenance/rental category does not establish lease or equipment recognition.'},
 {level1:'Operations',level2:'Maintenance Repairs',leaves:['Minor Plumbing Repairs','Minor Electrical Repairs','General Handyman Services','Appliance Repairs','Pest Control'],line:'MAINTENANCE',hospitality:'Property operation & maintenance'},
 {level1:'Operations',level2:'Bar',leaves:['Liquor','Beer','Fruit','Soft Drinks','Garnishes','Glasses','Bar equipment','Snacks for Resale'],line:'PENDING',hospitality:'Food & beverage · purchases / assets review',review:'Explicit saved treatment is preserved. Expensed purchases remain in P&L costs, but inventory use, asset treatment and cost of sales are not inferred.'},
 {level1:'Operations',level2:'Bar',leaves:['Decorations'],line:'BAR_OPERATING',hospitality:'Food & beverage · recorded operating costs'},
 {level1:'Operations',level2:'Bar',leaves:['DJ'],line:'SERVICES',hospitality:'Food & beverage · entertainment services'},
 {level1:'Sales and Marketing',level2:'Online Presence Bookings',leaves:['Online Travel Agent (OTA) Commissions','Website Hosting Fees','Booking Engine Subscription Fees'],line:'MARKETING',hospitality:'Sales & marketing · distribution'},
 {level1:'Sales and Marketing',level2:'Advertising and Promotions',leaves:['Digital Advertising','Promotional Material Printing'],line:'MARKETING',hospitality:'Sales & marketing · promotion'},
 {level1:'Sales and Marketing',level2:'Content and Brand Development',leaves:['Professional Photography & Videography','Social Media Management Tools/Services'],line:'MARKETING',hospitality:'Sales & marketing · content / brand'},
 {level1:'Administrative',level2:'Office and IT',leaves:['Office Supplies'],line:'ADMIN',hospitality:'Administration & general'},
 {level1:'Administrative',level2:'Office and IT',leaves:['Computer Software & Subscriptions','IT Support & Maintenance','Phone/Communication Services'],line:'TECHNOLOGY',hospitality:'Information & telecommunications'},
 {level1:'Administrative',level2:'Professional Services',leaves:['Legal Fees','Accounting & Bookkeeping Fees','Consulting Fees'],line:'ADMIN',hospitality:'Administration & general · professional services'},
 {level1:'Administrative',level2:'Financial and Legal',leaves:['Bank Commissions/Fees'],line:'PENDING',hospitality:'Finance · fee allocation review',review:'Transaction fees versus financing-related charges require Accounting review; this is not automatically interest expense.'},
 {level1:'Administrative',level2:'Financial and Legal',leaves:['Credit Card Processing Fees','Payment Gateway Fees'],line:'ADMIN',hospitality:'Administration & general · payment processing'},
 {level1:'Administrative',level2:'Licenses and Permits',leaves:['Business Operating Licenses','Health & Safety Permits','Fire Safety Certifications'],line:'INSURANCE_LICENSES',hospitality:'Operating licenses & permits'},
 {level1:'Administrative',level2:'Licenses and Permits',leaves:['Tourist/Occupancy Taxes'],line:'PENDING',hospitality:'Owner / tax · gross-net review',review:'This category does not establish income-tax expense or whether the amount is a pass-through liability. Saved treatment controls inclusion.'},
 {level1:'Capital Expenditures',level2:'Property Upgrades and Renovations',leaves:['Major Room Renovations','Bathroom Renovations','Kitchen Equipment Purchases/Upgrades','Common Area Furniture/Fixtures','Exterior Renovations'],line:'PENDING',hospitality:'Owner / capital · recognition review',review:'No capitalization or depreciation is inferred. If explicitly saved as P&L cost, retain the full amount pending Accounting review.'},
 {level1:'Capital Expenditures',level2:'Equipment Purchases',leaves:['New Computers/Laptops','Washing Machines/Dryers','HVAC System Installation/Replacement','Major Appliances','Security Camera Systems'],line:'PENDING',hospitality:'Owner / capital · recognition review',review:'No capitalization or depreciation is inferred. If explicitly saved as P&L cost, retain the full amount pending Accounting review.'},
 {level1:'Rent',level2:'Lease Mortgage Payments',leaves:['Monthly Rent Payment'],line:'RENT',hospitality:'Owner / lease · recognition review',review:'Recorded rent retains its saved P&L treatment. Cash rent does not establish operating/finance lease recognition or required adjustments.'},
 {level1:'Rent',level2:'Lease Mortgage Payments',leaves:['Mortgage Principal Payment'],line:'PENDING',hospitality:'Owner / financing · treatment review',review:'Exclude only when explicitly treated outside P&L. A saved P&L cost is retained visibly for Accounting review, not silently reclassified.'},
 {level1:'Rent',level2:'Lease Mortgage Payments',leaves:['Mortgage Interest Payment'],line:'INTEREST',hospitality:'Owner / financing · recorded interest'},
 {level1:'Rent',level2:'Property Taxes',leaves:['Municipal Property Tax'],line:'PENDING',hospitality:'Owner / property tax · recognition review',review:'Property tax is not income tax. Accounting must confirm expense presentation and timing; no adjustment is invented.'},
 {level1:'Rent',level2:'Property Insurance',leaves:['Building Insurance','Contents Insurance','Public Liability Insurance'],line:'INSURANCE_LICENSES',hospitality:'Property insurance · recorded expenses'},
];
export const incomeStatementMapping=definitions.flatMap(d=>d.leaves.map(level3=>({category:{level1:d.level1,level2:d.level2,level3},line:d.line,hospitality:d.hospitality,review:d.review??null})));
export const statementCategoryKey=(category:ExpenseCategory|null)=>JSON.stringify(category?[category.level1,category.level2,category.level3]:null);
const index=new Map(incomeStatementMapping.map(m=>[statementCategoryKey(m.category),m]));
export function statementMappingFor(category:ExpenseCategory|null){return index.get(statementCategoryKey(category))??{category,line:'PENDING' as const,hospitality:'Unmapped · Accounting allocation review',review:'The saved category is absent or unmapped. This P&L cost remains in totals and requires Accounting allocation.'};}
