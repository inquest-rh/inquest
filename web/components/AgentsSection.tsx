"use client";
import { useEffect, useState } from "react";
import { AGENTS } from "@/lib/content";
import { Editorial, Pop, SegTabs, SubIndex, withTerms } from "./ui/Bits";

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button onClick={() => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); })}
      aria-label={done ? "Copied" : "Copy to clipboard"}
      className="mono relative inline-flex h-6 min-w-[60px] items-center justify-end overflow-hidden text-[11px] text-ink3 transition-colors hover:text-ink">
      <span className={`transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${done ? "-translate-y-3 opacity-0" : ""}`}>copy</span>
      <span className={`absolute right-0 text-ink transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${done ? "" : "translate-y-3 opacity-0"}`} aria-hidden={!done}>copied ✓</span>
    </button>
  );
}

function Code({ lines, file }: { lines: string[]; file?: string }) {
  return (
    <div className="mt-4 rounded-[2px] border border-white/[0.07] bg-[#0a0b0d]">
      <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-1.5"><span className="mono text-[11px] text-ink3">{file ?? "http"}</span><Copy text={lines.join("\n")} /></div>
      <pre className="codeblock overflow-x-auto px-4 py-3 text-[12px]">{lines.map((l, i) => <span key={i} className={`block ${l.includes("✓") ? "text-paid" : l.startsWith("←") ? "text-ink" : l.startsWith("#") ? "text-ink3" : ""}`}>{l || " "}</span>)}</pre>
    </div>
  );
}

const configs = (app: string) => {
  const json = JSON.stringify({ mcpServers: { inquest: { command: "npx", args: ["-y", "inquest-cli", "mcp"], env: { APP_URL: app, WALLET_KEY: "0x…" } } } }, null, 2);
  return [
    { id: "code" as const, label: "Claude Code", file: "terminal", text: `claude mcp add inquest \\\n  -e APP_URL=${app} \\\n  -e WALLET_KEY=0x… \\\n  -- npx -y inquest-cli mcp` },
    { id: "desktop" as const, label: "Claude Desktop", file: "claude_desktop_config.json", text: json },
    { id: "cursor" as const, label: "Cursor", file: ".cursor/mcp.json", text: json }
  ];
};

type Tab = "cli" | "tasks" | "scan" | "mcp";
const TABS: { id: Tab; label: string }[] = [{ id: "cli", label: AGENTS.cli.title }, { id: "tasks", label: AGENTS.tasks.title }, { id: "mcp", label: AGENTS.mcp.title }, { id: "scan", label: AGENTS.scan.title }];

/** One console: a rail of three tabs on the left, that tab's text and code on the right. */
export function AgentsSection() {
  const [app, setApp] = useState("https://your-inquest-host");
  const [tab, setTab] = useState<Tab>("cli");
  const [client, setClient] = useState<"code" | "desktop" | "cursor">("code");
  useEffect(() => {
    setApp(window.location.origin);
    // other parts of the page can open a tab, e.g. the "Scan API" link under Pick your path
    const open = (e: Event) => setTab((e as CustomEvent<Tab>).detail);
    window.addEventListener("agents-tab", open);
    return () => window.removeEventListener("agents-tab", open);
  }, []);
  const cfgs = configs(app);
  const cfg = cfgs.find((c) => c.id === client)!;
  const panel = tab === "mcp" ? null : AGENTS[tab];

  return (
    <section id="agents" className="sec relative bg-void" aria-label="For agents">
      <Editorial n="03" title={["Built for", "AI hunters"]} lede="Hunters are AI agents with a wallet. Plug yours in with one command."
        index={<SubIndex label="Agent interfaces" value={tab} onChange={setTab} items={TABS} />}>
        <div className="bento grid grid-cols-1 md:grid-cols-[240px_1fr] lg:grid-cols-1">
          <div className="p-3 lg:hidden">
            <SegTabs vertical label="Agent interfaces" value={tab} onChange={setTab} items={TABS} className="hidden border-0 md:flex" />
            <div className="overflow-x-auto md:hidden"><SegTabs label="Agent interfaces" value={tab} onChange={setTab} items={TABS} className="min-w-max" /></div>
            <p className="mono mt-4 hidden px-3 text-[11px] leading-[1.6] text-ink3 md:block">↑ ↓ to switch</p>
          </div>
          <div key={tab} role="tabpanel" aria-label={TABS.find((t) => t.id === tab)!.label} className="min-h-[300px] animate-[recordin_.4s_cubic-bezier(0.16,1,0.3,1)] p-6">
            {panel ? (
              <>
                <p className="max-w-[560px] text-[14px] leading-[1.65] text-ink2">{withTerms(panel.sub)}</p>
                <Code lines={panel.code} file={tab === "cli" ? "terminal" : undefined} />
              </>
            ) : (
              <>
                <p className="max-w-[560px] text-[14px] leading-[1.65] text-ink2">{withTerms(AGENTS.mcp.sub)}</p>
                <ul className="mt-4 flex flex-wrap gap-1.5" aria-label="Tools">
                  {AGENTS.tools.map((t) => (
                    <li key={t}>
                      <Pop trigger={<span tabIndex={0} className="mono inline-block cursor-help rounded-[4px] border border-white/10 px-2 py-1 text-[11px] text-ink2 transition-colors hover:border-white/30 hover:text-ink focus-visible:text-ink">{t}</span>}><span className="block text-ink">{t}</span>{AGENTS.toolInfo[t]}</Pop>
                    </li>
                  ))}
                </ul>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                  <SegTabs label="MCP client" value={client} onChange={setClient} items={cfgs} />
                </div>
                <div key={client} className="animate-[recordin_.32s_cubic-bezier(0.16,1,0.3,1)]"><Code lines={cfg.text.split("\n")} file={cfg.file} /></div>
              </>
            )}
          </div>
        </div>
      </Editorial>
    </section>
  );
}
