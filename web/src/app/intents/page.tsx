import type { Metadata } from "next";

import { AllIntents } from "@/components/dashboard/all-intents";

export const metadata: Metadata = {
  title: "All intents · Recoil",
  description: "Every Recoil intent across Unichain Sepolia, Base Sepolia and Reactive Lasna, with per-hop latency.",
};

export default function IntentsPage() {
  return <AllIntents />;
}
