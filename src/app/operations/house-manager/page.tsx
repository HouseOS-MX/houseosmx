import { operatingDateFor } from "@/domain/operating-day";
import HouseManagerDay from "./HouseManagerDay";

export const dynamic = "force-dynamic";
export default function HouseManagerPage() {
  return <HouseManagerDay today={operatingDateFor()} />;
}
