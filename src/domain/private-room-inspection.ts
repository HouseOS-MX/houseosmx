import {dormBedChecks} from './dorm-inspection';
import {DORM_STANDARD} from './turnover-acceptance';
import {
  PRIVATE_ROOM_STANDARD, TURNOVER_ACCEPTANCE_CRITERIA, missingTurnoverAcceptanceCriteria,
  type TurnoverAcceptanceCriterion, type TurnoverStandard,
} from "./turnover-acceptance";

// Labels are needed only by the inspection form and its submission endpoint.
export const PRIVATE_ROOM_SECTIONS = [
  {
    title: "Bathroom",
    groups: [
      {
        title: "Cleanliness",
        checks: [
          {id:"BATH_TOILET", label:"Toilet clean inside and out, including seat and base"},
          {id:"BATH_SINK", label:"Sink and faucet spotless"},
          {id:"BATH_MIRROR", label:"Mirror spotless"},
          {id:"BATH_CABINET", label:"Under-sink cabinet clean and dry, including shelves and insides of doors"},
          {id:"BATH_CABINET_EMPTY", label:"No belongings, debris, moisture or signs of leaks inside the cabinet"},
          {id:"BATH_SHOWER_SURFACES", label:"Shower walls and tray spotless"},
          {id:"BATH_SHOWER_GLASS", label:"Shower glass spotless, free of watermarks and soap residue"},
          {id:"BATH_SHOWER_DRY", label:"Entire shower dry, including walls, tray and glass"},
          {id:"BATH_DRAIN", label:"Drain free of hair and debris"},
          {id:"BATH_FLOOR", label:"Bathroom floor clean and dry"},
          {id:"BATH_BIN", label:"Trash bin empty with a fresh liner"},
          {id:"BATH_ODOR", label:"No unpleasant odors"},
          {id:"BATH_MOLD", label:"No visible mold or mildew"},
        ],
      },
      {
        title: "Functionality",
        checks: [
          {id:"BATH_LEAKS", label:"No visible leaks or standing water"},
          {id:"BATH_LIGHTS", label:"Lights working"},
          {id:"BATH_LOCK", label:"Door and privacy lock working"},
          {id:"BATH_FIXTURES", label:"Fixtures secure and undamaged"},
        ],
      },
      {
        title: "Amenities",
        checks: [
          {id:"BATH_TOWELS", label:"Fresh bath towels"},
          {id:"BATH_HAND_TOWEL", label:"Fresh hand towel"},
          {id:"BATH_MAT", label:"Clean bath mat"},
          {id:"BATH_PAPER", label:"Toilet paper replenished"},
          {id:"BATH_HAND_SOAP", label:"Hand soap replenished"},
          {id:"BATH_SHOWER_SUPPLIES", label:"Shampoo and body wash replenished"},
        ],
      },
    ],
  },
  {
    title: "Bedroom",
    groups: [
      {
        title: "Bed and linen",
        checks: [
          {id:"ROOM_FITTED_SHEET", label:"Correct physical bed confirmed with a fresh, clean, fitted bottom sheet"},
          {id:"ROOM_TOP_SHEET", label:"Top sheet clean and properly tucked"},
          {id:"ROOM_PILLOWCASES", label:"Pillowcases clean and fresh"},
          {id:"ROOM_PILLOWS", label:"Pillows properly arranged"},
          {id:"ROOM_DUVET", label:"Duvet and cover clean and evenly positioned"},
          {id:"ROOM_BEDDING", label:"Bedding free of hair, stains, holes and wrinkles"},
          {id:"ROOM_MATTRESS", label:"Mattress and protector clean and undamaged"},
          {id:"ROOM_HEADBOARD", label:"Headboard clean and dust-free"},
        ],
      },
      {
        title: "Cleanliness",
        checks: [
          {id:"ROOM_FLOOR", label:"Floor clean and dry, including corners"},
          {id:"ROOM_UNDER_BED", label:"Under the bed clean and free of belongings"},
          {id:"ROOM_NIGHTSTANDS", label:"Bedside tables clean, including inside drawers"},
          {id:"ROOM_SURFACES", label:"Shelves and furniture dust-free"},
          {id:"ROOM_WARDROBE", label:"Wardrobe clean inside and out"},
          {id:"ROOM_MIRRORS", label:"Mirrors spotless"},
          {id:"ROOM_WINDOWS_CLEAN", label:"Windows and windowsills clean"},
          {id:"ROOM_CURTAINS", label:"Curtains clean and properly arranged"},
          {id:"ROOM_TOUCHPOINTS", label:"Light switches, handles and outlets clean"},
          {id:"ROOM_BIN", label:"Trash bin empty with a fresh liner"},
          {id:"ROOM_BELONGINGS", label:"No previous guest belongings"},
          {id:"ROOM_ODOR", label:"No unpleasant odors"},
          {id:"ROOM_PESTS", label:"No visible insects or signs of pests"},
        ],
      },
      {
        title: "Functionality",
        checks: [
          {id:"ROOM_LIGHTS", label:"Main lights working"},
          {id:"ROOM_BEDSIDE_LIGHTS", label:"Bedside lights working"},
          {id:"ROOM_COOLING", label:"Fan or air conditioning working where installed"},
          {id:"ROOM_WINDOWS", label:"Windows open, close and lock properly"},
          {id:"ROOM_PRIVACY", label:"Curtains provide adequate privacy"},
          {id:"ROOM_FURNITURE", label:"Furniture secure and undamaged"},
          {id:"ROOM_LOCK", label:"Door, handle and lock working properly"},
        ],
      },
      {
        title: "Final presentation",
        checks: [
          {id:"ROOM_LAYOUT", label:"Furniture correctly positioned"},
          {id:"ROOM_AMENITIES", label:"Room amenities complete and properly arranged"},
          {id:"ROOM_EQUIPMENT", label:"No cleaning equipment left behind"},
          {id:"ROOM_FINAL", label:"I physically checked the bed and room. They are welcoming and guest-ready with no defects affecting occupancy."},
        ],
      },
    ],
  },
] as const;

export type PrivateRoomCheck = (typeof PRIVATE_ROOM_SECTIONS)[number]["groups"][number]["checks"][number];
export const PRIVATE_ROOM_CRITERIA: readonly PrivateRoomCheck[] = PRIVATE_ROOM_SECTIONS.flatMap(
  section => section.groups.flatMap<PrivateRoomCheck>(group => group.checks)
);

export function acceptanceCriteriaFor(standard:TurnoverStandard):readonly TurnoverAcceptanceCriterion[] {
  return standard===DORM_STANDARD?dormBedChecks:standard===PRIVATE_ROOM_STANDARD ? PRIVATE_ROOM_CRITERIA : TURNOVER_ACCEPTANCE_CRITERIA;
}

export function missingInspectionChecks(value:unknown, standard:TurnoverStandard) {
  const missing=new Set(missingTurnoverAcceptanceCriteria(value,standard));
  return acceptanceCriteriaFor(standard).filter(check=>missing.has(check.id));
}
