"use client";
import dynamic from "next/dynamic";
import { SmoothScroll } from "@/components/SmoothScroll";
import { Navbar } from "@/components/Navbar";
import { Hero } from "@/components/Hero";
import { FlowSection } from "@/components/FlowSection";
import { CheckSection } from "@/components/CheckSection";
import { AgentsSection } from "@/components/AgentsSection";
import { Paths, Questions } from "@/components/Details";
import { Closing } from "@/components/Closing";
import { Settle, Chapter } from "@/components/motion/PageMotion";
import { Toaster } from "@/components/ui/Bits";
import { World } from "@/components/World";

const Stage = dynamic(() => import("@/components/gl/Stage").then((m) => m.Stage), { ssr: false });

/** A section placed on the canvas: hairline frame, registration marks, its number above the top edge. */
function Panel({ id, n, label, children }: { id: string; n: string; label: string; children: React.ReactNode }) {
  return (
    <div data-panel={id} className="wpanel" style={{ gridArea: id }}>
      <span className="wtag mono" aria-hidden="true">{n} · {label}</span>
      {children}
    </div>
  );
}

export default function Page() {
  return (
    <div className="relative bg-void">
      <a href="#top" className="sr-only z-[80] rounded-[4px] bg-[#f4f6f9] px-4 py-2 text-[12px] font-medium text-[#08090b] focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <SmoothScroll />
      <Navbar />
      <Settle />
      <Chapter />
      <World>
        <div data-cell="hub" className="wcell" style={{ gridArea: "hub" }}><Hero /></div>
        <Panel id="flow" n="01" label="How it works"><FlowSection /></Panel>
        <Panel id="check" n="02" label="The proof"><CheckSection /></Panel>
        <Panel id="agents" n="03" label="Agents"><AgentsSection /></Panel>
        <Panel id="pricing" n="04" label="Pricing"><Paths /></Panel>
        <Panel id="faq" n="05" label="Questions"><Questions /></Panel>
        <div data-panel="close" className="wcell wclose" style={{ gridArea: "close" }}><Closing /></div>
      </World>
      <div className="film-grain" aria-hidden="true" />
      <Toaster />
      <Stage />
    </div>
  );
}
