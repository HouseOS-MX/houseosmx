import type {MaintenanceTicket,MessageTemplate,TrainingProgram} from "@/domain/tools";

export const intakeSource={
  title:"Apapacho OS - Information Intake Form",
  version:"0",
  property:"Apapacho",
  note:"Source-derived operating specification. Designed system rules are marked separately from facts reported in the intake.",
};

export const apapachoOperatingRhythm=[
  {time:"07:00",event:"Reception opens",owner:"Front Desk",source:"Intake / Daily Operating Rhythm"},
  {time:"11:00",event:"Checkout deadline",owner:"Front Desk",source:"Intake / Daily Operating Rhythm"},
  {time:"11:20",event:"Reception releases dorm cleaning list",owner:"Front Desk → Cleaning",source:"Intake / Daily Operating Rhythm"},
  {time:"13:50",event:"Bed / room inspection",owner:"Volunteer / verifier",source:"Intake / Daily Operating Rhythm"},
  {time:"14:00",event:"Check-in begins",owner:"Front Desk",source:"Intake / Daily Operating Rhythm"},
  {time:"20:00",event:"Night cleaning begins",owner:"Cleaning",source:"Intake / Daily Operating Rhythm"},
  {time:"21:00",event:"Reception closes / Night Guard coverage begins",owner:"Night",source:"Intake / Daily Operating Rhythm"},
  {time:"23:00",event:"Quiet hours begin",owner:"Night / Management",source:"Intake / Daily Operating Rhythm"},
];

export const apapachoAreas=[
  {id:"area-frontdesk",name:"Front Desk",floor:"1F",kind:"GUEST",risk:["guest communication","payments","late checkout"]},
  {id:"area-coworking",name:"Coworking",floor:"2F",kind:"GUEST",risk:["Wi-Fi","cleanliness"]},
  {id:"area-second-terrace",name:"Second Terrace",floor:"2F",kind:"GUEST",risk:["cleanliness","noise"]},
  {id:"area-rooftop",name:"Terrace / Rooftop",floor:"4F",kind:"GUEST",risk:["events","noise","weather","cleanliness"]},
  {id:"area-kitchen",name:"Kitchen",floor:"4F",kind:"GUEST",risk:["cleanliness","equipment"]},
  {id:"area-front-terrace",name:"Front Terrace",floor:"4F",kind:"GUEST",risk:["cleanliness","noise"]},
  {id:"area-water-storage",name:"Water Tank Storage",floor:"Ground",kind:"STAFF_ONLY",risk:["water pressure"]},
  {id:"area-hk-storage-2",name:"Housekeeping Storage",floor:"2F",kind:"STAFF_ONLY",risk:["stock"]},
  {id:"area-maint-storage",name:"Maintenance Storage",floor:"2F",kind:"STAFF_ONLY",risk:["tools","parts"]},
  {id:"area-bar-storage",name:"Bar Storage",floor:"2F",kind:"STAFF_ONLY",risk:["stock","custody"]},
  {id:"area-luggage",name:"Luggage Storage",floor:"2F",kind:"STAFF_ONLY",risk:["custody","guest identity"]},
  {id:"area-hk-storage-3",name:"Housekeeping Storage",floor:"3F",kind:"STAFF_ONLY",risk:["stock"]},
  {id:"area-bar-staff",name:"Bar Staff Area",floor:"4F",kind:"STAFF_ONLY",risk:["custody"]},
];

export const apapachoAssets=[
  {id:"asset-wifi",name:"House Wi-Fi",area:"Whole house",criticality:"HIGH",knownProblems:["Wi-Fi issues","evening instability"],owner:"Maintenance"},
  {id:"asset-terminals",name:"Payment terminals",area:"Reception / Bar",criticality:"HIGH",knownProblems:["intermittent payment path"],owner:"Reception / Bar"},
  {id:"asset-bar-neons",name:"Bar neon lights",area:"4F Bar",criticality:"MEDIUM",knownProblems:["neon failure"],owner:"Maintenance"},
  {id:"asset-water",name:"Water pressure system",area:"Whole house",criticality:"HIGH",knownProblems:["low water pressure"],owner:"Maintenance"},
  {id:"asset-locks",name:"Door locks",area:"Rooms / access",criticality:"HIGH",knownProblems:["lock issues"],owner:"Maintenance"},
  {id:"asset-bathrooms",name:"Guest bathrooms",area:"1F / 2F / 3F",criticality:"HIGH",knownProblems:["cleanliness under event load","humidity"],owner:"Cleaning / Maintenance"},
  {id:"asset-rooftop-sound",name:"Rooftop sound path",area:"4F Rooftop",criticality:"HIGH",knownProblems:["event continuity","noise control"],owner:"Bar / Maintenance"},
];

export const apapachoProblemLibrary=[
  {id:"problem-wifi",name:"Wi-Fi issue",defaultOwner:"Maintenance",guestImpact:"HIGH",repeatThreshold:2,standardResponse:["Verify affected zone","Test access point / internet path","Give Reception a guest communication status","Confirm restoration"]},
  {id:"problem-payment",name:"Payment terminal issue",defaultOwner:"Reception / Bar",guestImpact:"HIGH",repeatThreshold:2,standardResponse:["Confirm alternate terminal / payment path","Protect guest transaction","Log failure","Verify normal path restored"]},
  {id:"problem-neon",name:"Bar neon failure",defaultOwner:"Maintenance",guestImpact:"LOW",repeatThreshold:2,standardResponse:["Identify failed unit / power path","Repair or isolate safely","Photo proof","Management verification"]},
  {id:"problem-bathroom",name:"Bathroom below standard",defaultOwner:"Cleaning",guestImpact:"HIGH",repeatThreshold:2,standardResponse:["Immediate recovery","Restock consumables","Verify floor safety","Independent recheck during high load"]},
  {id:"problem-noise",name:"Party / quiet-hours noise",defaultOwner:"Bar Manager / Night",guestImpact:"HIGH",repeatThreshold:2,standardResponse:["Reduce source","Send guest communication when relevant","Protect quiet-hours transition","Escalate repeat behavior"]},
  {id:"problem-water",name:"Low water pressure",defaultOwner:"Maintenance",guestImpact:"HIGH",repeatThreshold:2,standardResponse:["Confirm affected floors","Protect bathrooms and bar water","Escalate infrastructure cause","Confirm restored pressure"]},
  {id:"problem-late-checkout",name:"Late checkout / unreachable guest",defaultOwner:"Reception",guestImpact:"MEDIUM",repeatThreshold:2,standardResponse:["Contact guest","Protect turnover deadline","Follow house policy","Record impact on next arrival"]},
  {id:"problem-wrong-bed",name:"Guest changed bed without authorization",defaultOwner:"Reception",guestImpact:"MEDIUM",repeatThreshold:2,standardResponse:["Confirm actual occupancy","Correct Cloudbeds / bed assignment if needed","Communicate rule","Protect incoming reservation"]},
];

export const apapachoOperatingTriggers=[
  {when:"Friday event active",then:["Increase bathroom verification cadence","Require Bar stock / payment / sound preflight","Evaluate additional staffing / security","Name quiet-hours transition owner"],source:"Intake events + recurring bathroom/noise problems"},
  {when:"Heavy rain",then:["Increase bathroom / common-area floor checks","Watch rooftop / terrace condition"],source:"Intake recurring bathroom condition"},
  {when:"High shower load",then:["Increase bathroom checks","Protect consumables and floor safety"],source:"Intake recurring bathroom condition"},
  {when:"Guest arrival after 21:00",then:["Notify Night Guard","Use late-arrival guest message","Ensure bed assignment is unambiguous"],source:"Intake message templates + operating rhythm"},
  {when:"Room not verified by 13:50",then:["Keep room unavailable","Escalate cleaning / verification exception before 14:00 check-in"],source:"Intake cleaning / inspection rhythm + service recovery causes"},
];

export const apapachoWeeklyEvents=[
  {day:"Sunday",name:"Bazaar",owner:"Riva"},
  {day:"Monday",name:"Trivia",owner:"Riva"},
  {day:"Tuesday",name:"Lucha",owner:"Deanna"},
  {day:"Wednesday",name:"Karaoke",owner:"Riva"},
  {day:"Thursday",name:"Beer Pong",owner:"Tanya"},
  {day:"Friday",name:"Party with DJ / Band",owner:"Management / Huichi"},
  {day:"Saturday",name:"Xochimilco",owner:"Deanna"},
];

export const apapachoTrainingPrograms:TrainingProgram[]=[
  {id:"training-reception",title:"Reception certification",audience:"Reception",status:"PUBLISHED",owner:"Management",modules:[
    {id:"tr-r-01",title:"House identity + six philosophies",outcome:"Can explain how Apapacho should feel and translate the house philosophy into guest-facing behavior.",content:["Home-away-from-home intent","Social + clean + comfortable promise","Never become a soulless basic chain","Bare-minimum behavior, disrespect and dishonesty are unacceptable"],evidence:"Discussion + scenario",assessment:"Manager verbal check",source:"Intake / Apapacho Identity and Standards"},
    {id:"tr-r-02",title:"Property orientation",outcome:"Can identify rooms, guest areas, staff-only areas and high-risk zones.",content:["Rooms and floors","Reception / terraces / kitchen","Storage areas","High-maintenance zones"],evidence:"Walk-through",assessment:"Observed property tour",source:"Intake / Property Layout Details"},
    {id:"tr-r-03",title:"Daily operating rhythm",outcome:"Can execute the 07:00–21:00 Reception operating rhythm without missing critical handoffs.",content:["11:00 checkout","11:20 cleaning release","13:50 verification","14:00 check-in","21:00 Night Guard handoff"],evidence:"Observed shift",assessment:"Manager sign-off",source:"Intake / Daily Operating Rhythm"},
    {id:"tr-r-04",title:"Guest communication library",outcome:"Selects the correct approved guest message and records what was sent.",content:["Late arrival","Early arrival","Luggage storage","No-show","Late checkout","Noise complaint","Airport directions"],evidence:"Message scenarios",assessment:"5 scenario responses",source:"Intake / Cloudbeds + WhatsApp templates"},
    {id:"tr-r-05",title:"Guest incidents + service recovery",outcome:"Captures a guest issue, cares for the guest, routes the operating cause, verifies recovery and schedules follow-up.",content:["Complaint capture","Compensation requires management where applicable","Operational owner","Post-stay follow-up"],evidence:"Case simulation",assessment:"Manager observation",source:"Intake / Guest Experience + Complaint Procedure"},
    {id:"tr-r-06",title:"Supervised live shift",outcome:"Runs a real Reception shift while meeting checklist, communication and escalation standards.",content:["Open","Live guest flow","Handover","Exceptions"],evidence:"Observed shift",assessment:"Certified by manager",source:"Designed from intake priority #1 Staff Training"},
  ]},
  {id:"training-cleaning",title:"Cleaning + room readiness certification",audience:"Cleaning",status:"PUBLISHED",owner:"Cleaning Manager",modules:[
    {id:"tr-c-01",title:"Housekeeping operating rhythm",outcome:"Understands release, turnover, bathroom cadence and inspection deadlines.",content:["11:20 cleaning release","13:50 inspection","Hourly bathrooms when fully staffed","Event-sensitive recovery"],evidence:"Observed shift",assessment:"Manager sign-off",source:"Intake / Daily Operating Rhythm + Checklists"},
    {id:"tr-c-02",title:"Bathroom operating standard",outcome:"Maintains a bathroom that is safe, stocked and visibly cared for under normal and event load.",content:["Fixtures","Floor safety","Consumables","Bins","Odor","Event / rain triggers"],evidence:"Inspection",assessment:"Independent verification",source:"Intake / recurring bathroom problems"},
    {id:"tr-c-03",title:"Room turnover + independent verification",outcome:"Separates completion from verification and protects 14:00 arrival readiness.",content:["Turnover","Evidence","Verifier handoff","Failed inspection recovery"],evidence:"Room inspection",assessment:"Independent verifier",source:"Intake / Room checks + cleaning checklist"},
  ]},
  {id:"training-bar",title:"Bar + event operations certification",audience:"Bar",status:"PUBLISHED",owner:"Bar Manager",modules:[
    {id:"tr-b-01",title:"Bar open / close",outcome:"Opens and closes with stock, payment, cleanliness and custody controlled.",content:["Opening readiness","Payment continuity","Stock","Close totals","Photos"],evidence:"Photo + close record",assessment:"Bar Manager verification",source:"Intake / Bar procedures"},
    {id:"tr-b-02",title:"Event preflight",outcome:"Understands the bar as one subsystem of the event and protects sound, stock, payments, safety and quiet-hours transition.",content:["Stock","Glasses / juices / alcohol","Sound","Payments","Extra security signal","Close"],evidence:"Event preflight",assessment:"Event Lead sign-off",source:"Intake / Events and Social Rhythm"},
  ]},
];

export const apapachoMessageTemplates:MessageTemplate[]=[
  {id:"msg-late-arrival-en",title:"Late arrival after 21:00",category:"Arrival",language:"EN",channel:"CLOUDBEDS",audience:"Guest",trigger:"Guest advises arrival after 21:00",body:"Thanks for letting us know. Reception closes at 21:00, so we will alert the Night Guard. They can let you in and show you to your bed. Please visit Reception the next day for orientation or questions.",status:"PUBLISHED",requiresApproval:false},
  {id:"msg-late-arrival-es",title:"Llegada después de las 21:00",category:"Arrival",language:"ES",channel:"CLOUDBEDS",audience:"Guest",trigger:"Huésped avisa llegada después de las 21:00",body:"Gracias por avisarnos. Recepción cierra a las 21:00, así que avisaremos al guardia nocturno. Te podrá abrir y mostrar tu cama. Pasa por recepción al día siguiente para orientación o cualquier duda.",status:"PUBLISHED",requiresApproval:false},
  {id:"msg-early-arrival-en",title:"Early arrival before check-in",category:"Arrival",language:"EN",channel:"CLOUDBEDS",audience:"Guest",trigger:"Guest asks to arrive before 14:00",body:"You are welcome to arrive in the morning. Check-in starts at 14:00, but you may leave luggage at Reception and use the available guest facilities while you wait.",status:"PUBLISHED",requiresApproval:false},
  {id:"msg-late-checkout-en",title:"Late checkout reminder",category:"Checkout",language:"EN",channel:"WHATSAPP",audience:"Guest",trigger:"Guest remains after 11:00 checkout",body:"We noticed checkout was missed at 11:00. Please come to Reception as soon as possible so we can prepare the bed for the next guest. Reception will explain the applicable late-checkout policy if we cannot reach you.",status:"PUBLISHED",requiresApproval:false},
  {id:"msg-noise-en",title:"Dorm noise complaint",category:"House rules",language:"EN",channel:"WHATSAPP",audience:"Guest / dorm",trigger:"Noise complaint received during quiet-hours period",body:"We received a noise complaint from your room. Please lower the noise and avoid disturbing sleeping guests. Quiet hours begin at 23:00 and are part of the house rules. Thank you for helping protect the rest of the house.",status:"PUBLISHED",requiresApproval:false},
  {id:"msg-noise-es",title:"Queja de ruido en dormitorio",category:"House rules",language:"ES",channel:"WHATSAPP",audience:"Guest / dorm",trigger:"Se recibe queja de ruido durante horario de descanso",body:"Recibimos una queja por ruido proveniente de tu habitación. Por favor baja el volumen y evita molestar a quienes están descansando. El horario de silencio comienza a las 23:00 y forma parte de las reglas de la casa.",status:"PUBLISHED",requiresApproval:false},
  {id:"msg-refund-review",title:"Refund / discount requires management",category:"Service recovery",language:"EN",channel:"EMAIL",audience:"Internal",trigger:"Refund request outside standard flexible-rate rule",body:"Guest compensation request requires management review. Include the reservation, facts, guest impact, proposed remedy and operational cause before approval.",status:"PUBLISHED",requiresApproval:true},
];

export const apapachoMaintenanceSeed:MaintenanceTicket[]=[
  {id:"MT-001",title:"Wi-Fi instability during evening peak",area:"Whole house",assetId:"asset-wifi",problemClass:"Wi-Fi issue",severity:"URGENT",owner:"Maintenance",status:"DIAGNOSING",reportedAt:"Today 18:52",due:"Same day",detail:"Guest signal reported during evening peak. Verify affected zone and restore stable connection.",evidence:[]},
  {id:"MT-002",title:"Bar neon intermittent",area:"4F Bar",assetId:"asset-bar-neons",problemClass:"Bar neon failure",severity:"NORMAL",owner:"Maintenance",status:"ASSIGNED",reportedAt:"Today 12:10",due:"Within 3 days",detail:"Recurring neon failure. Repair or isolate safely and provide photo proof.",evidence:[]},
  {id:"MT-003",title:"3F bathroom humidity recurrence",area:"3F bathrooms",assetId:"asset-bathrooms",problemClass:"Humidity / bathroom infrastructure",severity:"NORMAL",owner:"Maintenance",status:"OPEN",reportedAt:"Today 09:30",due:"Within 3 days",detail:"Recurring humidity condition. Diagnose source rather than only surface recovery.",evidence:[]},
];

export const apapachoPermissionMatrix=[
  {role:"Owner",module:"All modules",view:true,create:true,edit:true,approve:true,export:true,sensitive:true,note:"Broad access; policy, price and payment approval."},
  {role:"General Manager",module:"All operating modules",view:true,create:true,edit:true,approve:true,export:true,sensitive:true,note:"Broad operating access including management communications."},
  {role:"Reception",module:"Guest / Reception / Maintenance",view:true,create:true,edit:true,approve:false,export:false,sensitive:false,note:"Limited PMS access; no wages, banking or executive-sensitive data."},
  {role:"Cleaning",module:"Cleaning / Maintenance",view:true,create:true,edit:true,approve:false,export:false,sensitive:false,note:"Cleaning lead may coordinate with volunteers / maintenance."},
  {role:"Bar",module:"Bar / Events",view:true,create:true,edit:true,approve:false,export:false,sensitive:false,note:"Parrot operational access; menu editing restricted in current operation."},
  {role:"Night Staff",module:"Night / Guest / Maintenance",view:true,create:true,edit:true,approve:false,export:false,sensitive:false,note:"Limited PMS + maintenance context."},
  {role:"Maintenance",module:"Maintenance",view:true,create:true,edit:true,approve:false,export:false,sensitive:false,note:"Can update work and evidence; management verifies."},
  {role:"Volunteer",module:"Assigned tasks / activities",view:true,create:false,edit:true,approve:false,export:false,sensitive:false,note:"No financial or sensitive employee data."},
];
