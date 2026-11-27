import {DatabaseSync} from "node:sqlite";
import {basename,dirname} from "node:path";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const {operatingDateFor}=require("../src/domain/operating-day.ts");

const {apapachoFrontDeskLiveChecklists,apapachoFrontDeskLiveStandards}=require('../src/config/properties/apapacho-front-desk-live-standards.ts');
const {apapachoCapacityChecklist,apapachoCapacityStandard}=require('../src/config/properties/apapacho-capacity-standard.ts');

export default function setup(){
  const file=process.env.HOUSEOS_DB_PATH;
  if(process.env.VERCEL_ENV||process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||!file||!basename(dirname(file)).startsWith("houseos-e2e-"))throw new Error("Synthetic source fixture requires the dedicated local E2E database.");
  process.env.HOUSEOS_E2E_SEEDED_DB=file;
  const db=new DatabaseSync(file);
  const stamp=new Date().toISOString(),date=operatingDateFor(new Date(stamp)),propertyId="8335835769864192";
  // Canonical Tools must exist before scoped/read-only routes can use it.
  // Never copy the application's legacy staff seed or any operator database.
  const tools={scheduleStatus:"DRAFT",scheduleAssignments:[],schedulePublications:{},people:[{id:"E2E-PERSON-RECEPTION",name:"Synthetic Reception",primaryFunction:"Front Desk",functions:["Front Desk","Maintenance"],phone:"",active:true}],calendarEvents:[],activityRecurrenceSeries:[],eventPlans:[],standards:[...apapachoFrontDeskLiveStandards,apapachoCapacityStandard],checklists:[...apapachoFrontDeskLiveChecklists,apapachoCapacityChecklist],marketingItems:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
  db.prepare("INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,1,?,?,?)").run("tools",JSON.stringify(tools),stamp,"SYNTHETIC CI Tools fixture");
  const conductStay={reservationID:"E2E-CONDUCT-R1",guestName:"E2E Conduct Guest",guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:"unit-24-1",roomName:"24 - bed 1",assignedRooms:[{roomID:"unit-24-1",roomName:"24 - bed 1"}],status:"checked_in",checkIn:date,checkOut:date,estimatedArrivalTime:null};
  const data={ok:true,source:"SYNTHETIC_PREVIEW",property:{id:propertyId,name:"SYNTHETIC CI"},date,asOf:stamp,arrivals:[],departures:[],inHouse:[conductStay],rooms:[],housekeeping:[],counts:{arrivals:0,departures:0,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:0,pendingDepartureUnits:0,inHouseReservations:1,inHouseGuests:1,occupiedUnits:1,availableUnits:0,bookedUnits:1,configuredBedCapacity:0,liveRoomUnits:0,occupancyPct:0,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0}};
  // Seed only current synthetic source truth. Do not forge Requirements or VERIFIED work.
  const state={schemaVersion:1,domain:"pms-today",source:"SYNTHETIC_CI",propertyId,syncedAt:stamp,serviceDate:date,data,attempts:1};
  db.prepare("INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,1,?,?,?)").run(`canonical:${propertyId}:pms-today`,JSON.stringify(state),stamp,"SYNTHETIC CI source fixture");
  db.close();
}
