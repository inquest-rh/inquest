import { BRAND, LINKS } from "@/lib/content";
import { GitHubGlyph, NpmGlyph, XGlyph } from "./XGlyph";

/** Where Inquest lives outside this page, as one hairline group of glyphs. Links with no target are left out. */
export function OutLinks({ className = "", size = 14, tip = "down" }: { className?: string; size?: number; tip?: "down" | "up" }) {
  const items = [
    LINKS.x && { href: LINKS.x, label: `${BRAND.name} on X`, hint: LINKS.xHandle, Icon: XGlyph },
    LINKS.github && { href: LINKS.github, label: `${BRAND.name} source on GitHub`, hint: LINKS.github.replace(/^https:\/\/github\.com\//, ""), Icon: GitHubGlyph },
    LINKS.npm && { href: LINKS.npm, label: `inquest-cli on npm`, hint: "npx inquest-cli", Icon: NpmGlyph }
  ].filter(Boolean) as { href: string; label: string; hint: string; Icon: typeof XGlyph }[];
  if (!items.length) return null;
  return (
    <ul className={`outlinks flex items-stretch divide-x divide-white/10 rounded-[2px] border border-white/10 ${className}`} aria-label="Elsewhere">
      {items.map(({ href, label, hint, Icon }) => (
        <li key={href} className="group relative">
          <a href={href} target="_blank" rel="noopener" aria-label={label} className="flex h-full items-center justify-center px-[9px] py-[7px] text-ink3 transition-colors duration-200 hover:bg-white/[0.04] hover:text-ink focus-visible:text-ink">
            <Icon className="block" size={size} />
          </a>
          <span role="tooltip" className={`mono pointer-events-none absolute left-1/2 ${tip === "up" ? "bottom-[calc(100%+8px)]" : "top-[calc(100%+8px)]"} z-50 -translate-x-1/2 whitespace-nowrap rounded-[2px] border border-white/10 bg-[#0a0b0d] px-2 py-1 text-[10.5px] text-ink2 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100`}>{hint}</span>
        </li>
      ))}
    </ul>
  );
}
