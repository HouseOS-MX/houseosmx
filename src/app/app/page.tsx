import FrontDeskCommand311 from "@/components/FrontDeskCommand311";
import FrontDeskExceptionControls311 from "@/components/FrontDeskExceptionControls311";
import FrontDeskClosingCapture from "@/components/FrontDeskClosingCapture";
import {BirthdayPlanningBridge} from "@/components/BirthdayPlanningBridge";

export default function FrontDeskPage(){return <><FrontDeskCommand311/><BirthdayPlanningBridge/><FrontDeskExceptionControls311 mode="actions"/><FrontDeskClosingCapture/></>}
