"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowUpRight,
  BarChart3,
  Box,
  Calendar,
  Code2,
  Cpu,
  GraduationCap,
  Layers,
  Megaphone,
  Search,
  ShoppingBag,
  Sparkles,
  Wallet,
} from "lucide-react";

export type TemplateCategory =
  | "All"
  | "3D & Spatial"
  | "AI & Agents"
  | "SaaS & Dashboards"
  | "E-Commerce"
  | "Fintech & Web3"
  | "Booking & Health"
  | "Marketing & Landing"
  | "Developer & DevTools"
  | "Education & Media";

export interface HyperTemplate {
  id: string;
  title: string;
  subtitle: string;
  category: Exclude<TemplateCategory, "All">;
  badge: string;
  gradient: string;
  prompt: string;
}

const CATEGORIES: TemplateCategory[] = [
  "All",
  "3D & Spatial",
  "AI & Agents",
  "SaaS & Dashboards",
  "E-Commerce",
  "Fintech & Web3",
  "Booking & Health",
  "Marketing & Landing",
  "Developer & DevTools",
  "Education & Media",
];

const CATEGORY_SPECS: {
  category: Exclude<TemplateCategory, "All">;
  badge: string;
  gradient: string;
  icon: React.ComponentType<{ className?: string }>;
  items: [string, string][];
}[] = [
  {
    category: "3D & Spatial",
    badge: "3D · WebGL",
    gradient: "from-[#070913] via-[#111936] to-[#1e1b4b]",
    icon: Box,
    items: [
      ["3D Spatial Product Studio", "Interactive 3D-tilting hero, PBR specs & pre-order configurator"],
      ["3D Automotive Configurator", "Paint finishes, wheel rim switcher & interior camera"],
      ["3D Architectural Walkthrough", "Floorplan hotspots, lighting modes & virtual tour"],
      ["3D Sneaker Drop Showcase", "360-degree viewer, limited-edition timer & size picker"],
      ["3D Drone & Robotics Lab", "Telemetry HUD, exploded parts view & flight specs"],
      ["3D Spatial Audio Experience", "Interactive soundstage & frequency visualizer"],
      ["3D Jewelry & Watch Atelier", "Macro zoom, engraving preview & luxury lookbook"],
      ["3D Interactive Globe Analytics", "Real-time geo arcs, traffic nodes & region filters"],
      ["3D Furniture Room Planner", "Drag-and-drop room layout & material swatches"],
      ["3D Gaming Hardware Launch", "RGB lighting presets, benchmark charts & specs"],
      ["3D Metaverse Event Venue", "Stage schedule, avatar passes & interactive map"],
    ],
  },
  {
    category: "AI & Agents",
    badge: "AI · Agentic",
    gradient: "from-[#130b24] via-[#261447] to-[#0f172a]",
    icon: Cpu,
    items: [
      ["AI Agent Command Center", "Multi-model chat, tool traces & prompt playground"],
      ["AI Code Reviewer & PR Bot", "Diff viewer, security findings & inline suggestions"],
      ["AI Voice & Podcast Studio", "Waveform editor, voice cloning & transcript sync"],
      ["AI Image & Brand Generator", "Prompt-to-asset gallery, style presets & upscaler"],
      ["AI Legal Contract Analyzer", "Clause risk highlights, redline diff & summary"],
      ["AI SQL & Data Copilot", "Natural language to SQL, schema explorer & charts"],
      ["AI Customer Support Desk", "Auto-triage inbox, suggested replies & SLA tracker"],
      ["AI Resume & Interview Coach", "ATS score, mock interview Q&A & feedback"],
      ["AI Research Paper Synthesizer", "PDF citations, key takeaways & knowledge graph"],
      ["AI Workflow Automation Builder", "Visual node canvas, triggers & execution logs"],
      ["AI Meeting Notes & Action Tracker", "Speaker diarization, tasks & calendar sync"],
    ],
  },
  {
    category: "SaaS & Dashboards",
    badge: "SaaS · Pro",
    gradient: "from-[#0b1020] via-[#132042] to-[#0f172a]",
    icon: BarChart3,
    items: [
      ["Enterprise SaaS Analytics", "Live KPI cards, MRR sparklines & cohort tables"],
      ["Multi-Tenant CRM & Pipeline", "Kanban deals, contact timeline & revenue forecast"],
      ["Project & Sprint Tracker", "Backlog, velocity charts, assignees & status pills"],
      ["HR & People Operations Hub", "Employee directory, PTO calendar & onboarding"],
      ["Inventory & Warehouse Ops", "SKU stock alerts, supplier POs & barcode scan"],
      ["Helpdesk & Ticketing Portal", "Priority queues, SLA timers & customer portal"],
      ["Subscription Billing Console", "Plan tiers, usage meters, invoices & webhooks"],
      ["Fleet & Logistics Telemetry", "Live route status, fuel efficiency & dispatch"],
      ["Real-Time Server Monitoring", "CPU/memory graphs, incident timeline & alerts"],
      ["Executive OKR & KPI Board", "Company goals, quarterly progress & team alignment"],
      ["Feature Flag & Experimentation", "Rollout percentages, A/B lift & audit trail"],
    ],
  },
  {
    category: "E-Commerce",
    badge: "E-Commerce",
    gradient: "from-[#1c1917] via-[#292524] to-[#44403c]",
    icon: ShoppingBag,
    items: [
      ["Luxury Minimal Storefront", "Editorial lookbook, quick-view & slide-out cart"],
      ["Modern Electronics & Tech Store", "Spec comparison, bundle builder & reviews"],
      ["Artisan Coffee & Roastery Shop", "Subscription grind selector & tasting notes"],
      ["Organic Skincare & Beauty Brand", "Routine quiz, ingredient glossary & cart"],
      ["Digital Downloads Marketplace", "Instant license keys, creator payouts & previews"],
      ["Custom Print-on-Demand Studio", "Live merch mockup preview & size guide"],
      ["Streetwear & Drop Calendar", "Countdown timer, waitlist & lookbook"],
      ["Homeware & Interior Boutique", "Room bundles, wishlist & material filters"],
      ["Wholesale B2B Order Portal", "Bulk pricing tiers, CSV upload & net terms"],
      ["Pet Care Subscription Box", "Breed quiz, monthly box builder & portal"],
      ["Gourmet Meal Prep Storefront", "Weekly menu picker, macros & delivery slots"],
    ],
  },
  {
    category: "Fintech & Web3",
    badge: "Fintech",
    gradient: "from-[#06221b] via-[#0b3b2e] to-[#041410]",
    icon: Wallet,
    items: [
      ["Fintech Portfolio & Cards", "Multi-currency balance, virtual cards & ledger"],
      ["Expense & Corporate Card Hub", "Receipt OCR, spend limits & approval flows"],
      ["Crypto & DeFi Portfolio Tracker", "Token prices, yield APY & wallet analytics"],
      ["Invoice & Freelance Accounting", "PDF invoices, tax estimates & payment links"],
      ["Stock & ETF Research Terminal", "Candlestick charts, watchlists & earnings"],
      ["Peer-to-Peer Split & Payments", "Group expenses, instant settle & activity feed"],
      ["Startup Cap Table & Equity", "Shareholders, vesting schedules & 409A view"],
      ["Mortgage & Loan Calculator Suite", "Amortization schedule, rates & pre-approval"],
      ["Treasury & Cashflow Forecaster", "Runway projection, burn rate & scenarios"],
      ["Micro-Investing & Savings Goals", "Auto-roundups, goal jars & return projections"],
      ["Insurance Claims & Policy Portal", "Coverage cards, claim upload & status tracker"],
    ],
  },
  {
    category: "Booking & Health",
    badge: "Booking",
    gradient: "from-[#0c2d48] via-[#145da0] to-[#0c2d48]",
    icon: Calendar,
    items: [
      ["Smart Clinic & Salon Booking", "Practitioner slots, calendar & instant booking"],
      ["Telehealth & Patient Portal", "Video visit queue, prescriptions & lab results"],
      ["Boutique Hotel & Resort Booking", "Room gallery, date range & concierge add-ons"],
      ["Fitness Studio & Class Pass", "Weekly schedule, instructor bios & credits"],
      ["Restaurant & Table Reservations", "Floorplan seating, menu & dietary notes"],
      ["Coworking Space Desk Booker", "Hot-desk map, meeting rooms & passes"],
      ["Car Rental & Fleet Booking", "Vehicle filters, pickup dates & insurance"],
      ["Spa & Wellness Retreat Planner", "Treatment packages, therapists & gift cards"],
      ["Home Services & Repair Booking", "Instant quote, technician ETA & checklist"],
      ["Dental & Orthodontics Scheduler", "Treatment plans, X-ray gallery & reminders"],
      ["Event & Conference Ticketing", "Tiered passes, speaker lineup & QR check-in"],
    ],
  },
  {
    category: "Marketing & Landing",
    badge: "Growth",
    gradient: "from-[#3b0764] via-[#6b21a8] to-[#1e1b4b]",
    icon: Megaphone,
    items: [
      ["AI Startup Launch Page", "Bento feature grid, pricing toggle & waitlist"],
      ["Creative Agency 3D Portfolio", "Case studies, showreel & inquiry form"],
      ["Developer API Product Landing", "Interactive code tabs, latency benchmarks & CTA"],
      ["Mobile App Showcase & Download", "Device mockups, App Store badges & reviews"],
      ["Newsletter & Media Publication", "Featured essays, archive search & subscribe"],
      ["SaaS Pricing & Comparison Hub", "Annual/monthly switch, FAQ & enterprise CTA"],
      ["Product Hunt Launch Microsite", "Live upvote badge, demo video & maker notes"],
      ["B2B Lead Gen & ROI Calculator", "Interactive savings slider & demo scheduler"],
      ["Nonprofit & Fundraising Campaign", "Donation tiers, impact counters & stories"],
      ["Podcast Network & Episode Hub", "Audio player, guest directory & transcripts"],
      ["Architecture & Design Studio", "Full-bleed photography, awards & studio bio"],
    ],
  },
  {
    category: "Developer & DevTools",
    badge: "DevTools",
    gradient: "from-[#090d16] via-[#1e293b] to-[#0f172a]",
    icon: Code2,
    items: [
      ["API Docs & Interactive Playground", "Endpoint explorer, live curl/fetch & auth"],
      ["Status Page & Incident History", "Uptime bars, component health & RSS"],
      ["Changelog & Release Notes Hub", "Version timeline, tags & subscriber updates"],
      ["Component Design System Docs", "Live token swatches, props table & preview"],
      ["Webhook Debugger & Inspector", "Live payload viewer, replay & signature check"],
      ["Error Tracking & Log Explorer", "Stack traces, severity filters & trends"],
      ["Cloud Deployment Dashboard", "Build logs, preview URLs & env var manager"],
      ["SQL Query & Schema Visualizer", "ER diagram, table browser & query runner"],
      ["Open Source Repo Showcase", "Contributors, star history & quickstart"],
      ["CI/CD Pipeline Monitor", "Workflow runs, duration charts & artifacts"],
      ["Secret & Key Vault Manager", "Scoped tokens, rotation reminders & audit log"],
    ],
  },
  {
    category: "Education & Media",
    badge: "Edu · Media",
    gradient: "from-[#1e1b4b] via-[#312e81] to-[#1e293b]",
    icon: GraduationCap,
    items: [
      ["Interactive Coding Bootcamp", "Lesson sidebar, code challenges & progress"],
      ["Online Course & LMS Platform", "Video chapters, quizzes & certificates"],
      ["Flashcard & Spaced Repetition", "Deck builder, study streak & mastery stats"],
      ["Music & Beat Streaming App", "Playlist queue, waveform scrubber & library"],
      ["Photo & Video Creator Portfolio", "Lightbox gallery, EXIF data & licensing"],
      ["Community Forum & Q&A Hub", "Upvotes, topic tags & accepted answers"],
      ["Language Learning Companion", "Daily lessons, pronunciation & vocab deck"],
      ["Recipe & Meal Planning Studio", "Ingredient scaling, timer & grocery list"],
      ["Travel Itinerary & Map Planner", "Day-by-day stops, budget & packing list"],
      ["Book Club & Reading Tracker", "Reading goals, highlights & reviews"],
      ["Kids STEM Interactive Lab", "Visual experiments, badges & parent view"],
      ["Live Webinar & Workshop Hub", "Countdown, Q&A chat & replay library"],
      ["Digital Magazine & Editorial", "Multi-column layout, tags & reading time"],
      ["Sports Team & League Tracker", "Standings, match schedule & player stats"],
    ],
  },
];

export const HYPER_TEMPLATES: HyperTemplate[] = CATEGORY_SPECS.flatMap((spec) =>
  spec.items.map(([title, subtitle], idx) => ({
    id: `${spec.category.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${idx + 1}`,
    title,
    subtitle,
    category: spec.category,
    badge: spec.badge,
    gradient: spec.gradient,
    prompt: `Build a production-grade ${title} web application: ${subtitle}. Include responsive modern UI, realistic interactive state, clean typography, and polished animations.`,
  }))
);

const ICON_BY_CATEGORY = Object.fromEntries(
  CATEGORY_SPECS.map((s) => [s.category, s.icon])
) as Record<Exclude<TemplateCategory, "All">, React.ComponentType<{ className?: string }>>;

const PAGE_SIZE = 12;

interface HyperTemplatesGridProps {
  onSelectTemplate: (tpl: HyperTemplate) => void;
}

export function HyperTemplatesGrid({ onSelectTemplate }: HyperTemplatesGridProps) {
  const [category, setCategory] = useState<TemplateCategory>("All");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return HYPER_TEMPLATES.filter((t) => {
      if (category !== "All" && t.category !== category) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.subtitle.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  const visible = filtered.slice(0, visibleCount);

  return (
    <div className="space-y-5">
      {/* Category filter + search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setCategory(cat);
                  setVisibleCount(PAGE_SIZE);
                }}
                className={`rounded-full px-3 py-1 text-xs transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground font-medium"
                    : "bb-hairline bg-surface-base text-ink-2 hover:bg-muted"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-4" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder={`Search ${HYPER_TEMPLATES.length} templates…`}
            className="bb-hairline h-9 w-full rounded-full bg-surface-base pl-9 pr-3 text-xs text-ink outline-none placeholder:text-ink-4 focus:ring-2 focus:ring-brand/30"
          />
        </div>
      </div>

      {/* Grid */}
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((tpl) => {
          const Icon = ICON_BY_CATEGORY[tpl.category];
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onSelectTemplate(tpl)}
              className="group text-left block"
            >
              <div
                className={`bb-hairline relative aspect-[16/10] overflow-hidden rounded-2xl bg-gradient-to-br ${tpl.gradient} p-4 text-white transition-all group-hover:scale-[1.01] group-hover:shadow-card flex flex-col justify-between`}
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-medium backdrop-blur-xs">
                    <Icon className="size-3" />
                    {tpl.badge}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-black/50 px-2 py-0.5 text-[10px] font-medium opacity-0 transition-opacity group-hover:opacity-100">
                    <Sparkles className="size-2.5" />
                    Use
                    <ArrowUpRight className="size-2.5" />
                  </span>
                </div>

                {/* Miniature UI wireframe */}
                <div className="my-auto rounded-xl border border-white/15 bg-white/5 p-2.5 backdrop-blur-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="h-1.5 w-16 rounded-full bg-white/40" />
                    <div className="h-1.5 w-6 rounded-full bg-emerald-400/70" />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="h-6 rounded bg-white/10" />
                    <div className="h-6 rounded bg-white/10" />
                    <div className="h-6 rounded bg-white/10" />
                  </div>
                </div>

                <div className="text-xs font-semibold truncate">{tpl.title}</div>
              </div>
              <div className="mt-2.5 px-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[14px] font-medium text-ink truncate">{tpl.title}</p>
                  <Layers className="size-3.5 shrink-0 text-ink-4 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <p className="mt-0.5 line-clamp-1 text-[13px] text-ink-3">{tpl.subtitle}</p>
              </div>
            </button>
          );
        })}
      </div>

      {visible.length < filtered.length && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="bb-hairline rounded-full bg-surface-base px-5 py-2 text-xs font-medium text-ink transition-colors hover:bg-muted"
          >
            Load more templates ({filtered.length - visible.length} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
