import type { Metadata } from "next";
import { ArmyDesktopPlayground } from "@/components/army-desktop-playground";

export const metadata: Metadata = {
  title: "Nova — desktop playground",
  description: "An owner-designed Army space. Shape the layout as its host, or explore the member view.",
};
export default function Page() { return <ArmyDesktopPlayground />; }
