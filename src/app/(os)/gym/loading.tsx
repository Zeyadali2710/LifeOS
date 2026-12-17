import { RouteLoading } from "@/features/shell/route-state";

export default function Loading() {
  return <RouteLoading route="gym" bars={[[56, "100%"], [240, "100%"], [64, "100%"], [64, "100%"]]} />;
}
