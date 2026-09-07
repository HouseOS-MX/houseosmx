import FrontDeskCommand311 from "@/components/FrontDeskCommand311";
import FrontDeskExceptionControls311 from "@/components/FrontDeskExceptionControls311";
import FrontDeskClosingCapture from "@/components/FrontDeskClosingCapture";
import {BirthdayPlanningBridge} from "@/components/BirthdayPlanningBridge";
import {DepartmentWork} from "@/components/DepartmentWork";

export default function FrontDeskPage(){return <><FrontDeskCommand311/><div className="page" style={{display:"grid",gap:18}}><DepartmentWork department="Front Desk"/><DepartmentWork department="Night"/></div><BirthdayPlanningBridge/><FrontDeskExceptionControls311 mode="actions"/><FrontDeskClosingCapture/></>}
