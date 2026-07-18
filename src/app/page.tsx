"use client";

import React, { useState, useEffect, useRef } from "react";
import { motion, useScroll, useTransform, AnimatePresence } from "framer-motion";
import {
  Terminal,
  ChevronDown,
  Github,
  MessageCircle,
  BookOpen,
  Download,
  Copy,
  Check,
  ArrowRight,
  Zap,
  Shield,
  Brain,
  ExternalLink,
} from "lucide-react";

/* ─── Install command per OS ─── */
const INSTALL_COMMANDS = {
  macos:   "curl -fsSL https://typus.sh/install.sh | bash",
  linux:   "wget -qO- https://typus.sh/install.sh | bash",
  windows: "irm https://typus.sh/install.ps1 | iex",
} as const;

type OS = keyof typeof INSTALL_COMMANDS;

/* ─── Radial spokes decoration ─── */
function RadialSpokes({ count = 48 }: { count?: number }) {
  return (
    <div className="absolute inset-0 pointer-events-none">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="absolute left-1/2 top-1/2 origin-bottom"
          style={{
            width: 1,
            height: "38%",
            transform: `rotate(${i * (360 / count)}deg) translateX(-50%) translateY(-100%)`,
            background: `linear-gradient(to top, rgba(224,197,143,${0.05 + (i % 3) * 0.04}), transparent)`,
          }}
        />
      ))}
    </div>
  );
}

/* ─── Pill badge ─── */
function Pill({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-semibold tracking-[0.18em] uppercase"
      style={{
        background: "rgba(224,197,143,0.12)",
        border: "1px solid rgba(224,197,143,0.25)",
        color: "#E0C58F",
      }}
    >
      {children}
    </span>
  );
}

/* ─── Feature card ─── */
function FeatureCard({
  icon: Icon,
  title,
  description,
  delay,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
  delay: number;
}) {
  return (
    <motion.div
      className="glass-card rounded-2xl p-6 flex flex-col gap-4 group hover:border-[rgba(224,197,143,0.35)] transition-all duration-500"
      initial={{ opacity: 0, y: 40 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.7, delay }}
      whileHover={{ y: -4 }}
    >
      <div
        className="w-10 h-10 rounded-xl flex items-center justify-center"
        style={{ background: "rgba(224,197,143,0.15)", border: "1px solid rgba(224,197,143,0.2)" }}
      >
        <Icon className="w-5 h-5" style={{ color: "#E0C58F" }} />
      </div>
      <h3
        className="font-serif text-lg leading-snug"
        style={{ color: "#F5F0E9" }}
      >
        {title}
      </h3>
      <p className="text-sm leading-relaxed" style={{ color: "#D9CBC2", opacity: 0.8 }}>
        {description}
      </p>
    </motion.div>
  );
}

/* ═══════════════════════════════════════════════
   Main Page
═══════════════════════════════════════════════ */
export default function Home() {
  const [activeOS, setActiveOS]   = useState<OS>("macos");
  const [copied, setCopied]       = useState(false);
  const [menuOpen, setMenuOpen]   = useState(false);
  const containerRef              = useRef<HTMLDivElement>(null);

  const { scrollY } = useScroll();
  const navBg = useTransform(scrollY, [0, 80], ["rgba(17,34,80,0)", "rgba(17,34,80,0.85)"]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(INSTALL_COMMANDS[activeOS]);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  /* Parallax on hero BG */
  const bgY = useTransform(scrollY, [0, 600], ["0%", "18%"]);

  return (
    <div
      ref={containerRef}
      className="min-h-screen relative overflow-x-hidden"
      style={{ background: "#0A1628", fontFamily: "'Inter', system-ui, sans-serif" }}
    >

      {/* ── Background layer ── */}
      <motion.div
        className="fixed inset-0 z-0"
        style={{ y: bgY }}
      >
        {/* Whale shark photo */}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: "url('/whale-sharks.png')",
            backgroundSize: "cover",
            backgroundPosition: "center 40%",
            backgroundRepeat: "no-repeat",
            opacity: 0.55,
          }}
        />
        {/* Deep gradient overlay */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(10,22,40,0.45) 0%, rgba(17,34,80,0.25) 40%, rgba(10,22,40,0.75) 80%, #0A1628 100%)",
          }}
        />
        {/* Radial vignette */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 80% 60% at 50% 40%, transparent 30%, rgba(10,22,40,0.6) 100%)",
          }}
        />
      </motion.div>

      {/* ── Navigation ── */}
      <motion.nav
        className="fixed top-0 left-0 right-0 z-50 px-6 md:px-12 py-5"
        style={{ background: navBg, backdropFilter: "blur(12px)" }}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between">

          {/* Left links */}
          <div className="hidden md:flex items-center gap-10">
            {[["NOUS", "#nous"], ["DOCS", "#docs"]].map(([label, href]) => (
              <motion.a
                key={label}
                href={href}
                className="text-[11px] font-semibold tracking-[0.22em] transition-colors duration-300"
                style={{ color: "rgba(245,240,233,0.65)" }}
                whileHover={{ color: "#E0C58F" } as never}
              >
                {label}
              </motion.a>
            ))}
          </div>

          {/* Centre wordmark */}
          <div className="flex flex-col items-center gap-1.5">
            <motion.span
              className="font-serif text-[26px] tracking-[0.22em] select-none"
              style={{ color: "#F5F0E9", letterSpacing: "0.25em" }}
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7 }}
            >
              TYPUS
            </motion.span>
            <div className="flex items-center gap-3">
              <motion.a
                href="https://discord.gg/typus"
                aria-label="Discord"
                whileHover={{ scale: 1.25, rotate: 6 }}
                whileTap={{ scale: 0.9 }}
              >
                <MessageCircle
                  className="w-3.5 h-3.5 transition-colors duration-300"
                  style={{ color: "rgba(245,240,233,0.5)" }}
                />
              </motion.a>
              <motion.a
                href="https://github.com/typus-ai/typus"
                aria-label="GitHub"
                whileHover={{ scale: 1.25, rotate: -6 }}
                whileTap={{ scale: 0.9 }}
              >
                <Github
                  className="w-3.5 h-3.5 transition-colors duration-300"
                  style={{ color: "rgba(245,240,233,0.5)" }}
                />
              </motion.a>
            </div>
          </div>

          {/* Right links */}
          <div className="hidden md:flex items-center gap-10">
            <div className="relative group">
              <button
                className="flex items-center gap-1 text-[11px] font-semibold tracking-[0.22em] transition-colors duration-300"
                style={{ color: "rgba(245,240,233,0.65)" }}
                onMouseEnter={() => setMenuOpen(true)}
                onMouseLeave={() => setMenuOpen(false)}
              >
                PRODUCTS
                <ChevronDown className="w-3 h-3" />
              </button>

              <AnimatePresence>
                {menuOpen && (
                  <motion.div
                    className="glass-strong absolute top-8 right-0 rounded-xl py-2 min-w-[160px] overflow-hidden"
                    initial={{ opacity: 0, y: -6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0,  scale: 1 }}
                    exit={{    opacity: 0, y: -6, scale: 0.97 }}
                    transition={{ duration: 0.18 }}
                    onMouseEnter={() => setMenuOpen(true)}
                    onMouseLeave={() => setMenuOpen(false)}
                  >
                    {[
                      ["Typus Desktop", "/app"],
                      ["Typus Cloud",   "#cloud"],
                      ["Typus API",     "#api"],
                    ].map(([name, href]) => (
                      <a
                        key={name}
                        href={href}
                        className="flex items-center justify-between px-4 py-2.5 text-xs font-medium transition-colors duration-200 hover:bg-white/5"
                        style={{ color: "#D9CBC2" }}
                      >
                        {name}
                        <ExternalLink className="w-3 h-3 opacity-50" />
                      </a>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <motion.a
              href="#install"
              className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.22em] transition-colors duration-300"
              style={{ color: "rgba(245,240,233,0.65)" }}
              whileHover={{ color: "#E0C58F" } as never}
            >
              INSTALL
              <Download className="w-3 h-3" />
            </motion.a>
          </div>

          {/* Mobile hamburger placeholder */}
          <button className="md:hidden flex flex-col gap-1.5 p-1" aria-label="Menu">
            <span className="w-5 h-px" style={{ background: "#F5F0E9" }} />
            <span className="w-5 h-px" style={{ background: "#F5F0E9" }} />
            <span className="w-3 h-px" style={{ background: "#F5F0E9" }} />
          </button>
        </div>
      </motion.nav>

      {/* ── Hero ── */}
      <section className="relative z-10 min-h-screen flex items-center px-6 md:px-12 pt-24 pb-16">
        <div className="max-w-7xl mx-auto w-full grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-12 xl:gap-20 items-center">

          {/* Left column */}
          <motion.div
            className="space-y-10"
            initial={{ opacity: 0, x: -40 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          >
            {/* Badges */}
            <div className="flex flex-wrap items-center gap-3">
              <Pill>Open Source</Pill>
              <span className="w-1 h-1 rounded-full" style={{ background: "#E0C58F", opacity: 0.5 }} />
              <Pill>MIT License</Pill>
              <span className="w-1 h-1 rounded-full" style={{ background: "#E0C58F", opacity: 0.5 }} />
              <Pill>
                <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "#4ade80" }} />
                v0.2 Live
              </Pill>
            </div>

            {/* Headline */}
            <div>
              <h1
                className="font-serif font-bold leading-[0.92] tracking-tight"
                style={{
                  fontSize: "clamp(3.4rem, 8vw, 7rem)",
                  color: "#F5F0E9",
                }}
              >
                THE AGENT<br />
                <span className="text-gradient-typus">THAT GROWS</span><br />
                WITH YOU
              </h1>
            </div>

            {/* Subline */}
            <p
              className="text-base md:text-lg leading-relaxed max-w-xl"
              style={{ color: "rgba(217,203,194,0.8)" }}
            >
              A small language model pipeline with human-in-the-loop
              mediation — built to learn your workflow, respect your
              boundaries, and evolve alongside your ambitions.
            </p>

            {/* CTA row */}
            <div className="flex flex-wrap items-center gap-4">
              <motion.a
                href="/app"
                className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full font-semibold text-sm tracking-wide transition-all duration-300"
                style={{
                  background: "linear-gradient(135deg, #3C507D, #2a3a66)",
                  color: "#F5F0E9",
                  border: "1px solid rgba(224,197,143,0.3)",
                  boxShadow: "0 4px 20px rgba(60,80,125,0.5)",
                }}
                whileHover={{ scale: 1.04, boxShadow: "0 6px 30px rgba(60,80,125,0.7)" }}
                whileTap={{ scale: 0.97 }}
              >
                Launch App
                <ArrowRight className="w-4 h-4" />
              </motion.a>

              <motion.a
                href="https://github.com/typus-ai/typus"
                className="inline-flex items-center gap-2 px-7 py-3.5 rounded-full font-semibold text-sm tracking-wide transition-all duration-300"
                style={{
                  background: "rgba(245,240,233,0.06)",
                  color: "#D9CBC2",
                  border: "1px solid rgba(217,203,194,0.2)",
                }}
                whileHover={{
                  background: "rgba(245,240,233,0.1)",
                  color: "#F5F0E9",
                } as never}
                whileTap={{ scale: 0.97 }}
              >
                <Github className="w-4 h-4" />
                Star on GitHub
              </motion.a>
            </div>

            {/* ─── Install section ─── */}
            <div id="install" className="space-y-4 pt-2">
              <p
                className="text-[10px] font-semibold tracking-[0.28em] uppercase"
                style={{ color: "rgba(217,203,194,0.55)" }}
              >
                Install via Terminal
              </p>

              {/* OS tabs */}
              <div className="flex items-center gap-5">
                {(["macos", "linux", "windows"] as OS[]).map((os) => (
                  <button
                    key={os}
                    onClick={() => setActiveOS(os)}
                    className="relative text-[10px] font-semibold tracking-[0.18em] uppercase pb-1 transition-colors duration-300"
                    style={{ color: activeOS === os ? "#E0C58F" : "rgba(217,203,194,0.4)" }}
                  >
                    {os}
                    {activeOS === os && (
                      <motion.div
                        layoutId="os-tab-underline"
                        className="absolute bottom-0 left-0 right-0 h-px"
                        style={{ background: "#E0C58F" }}
                        transition={{ duration: 0.25 }}
                      />
                    )}
                  </button>
                ))}
              </div>

              {/* Command box */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeOS}
                  className="glass-strong rounded-xl px-5 py-4 flex items-center justify-between gap-4 shadow-aqua group"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{    opacity: 0, y: -4 }}
                  transition={{ duration: 0.2 }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Terminal
                      className="w-4 h-4 shrink-0"
                      style={{ color: "#E0C58F" }}
                    />
                    <code
                      className="text-sm font-mono truncate"
                      style={{ color: "rgba(245,240,233,0.88)" }}
                    >
                      {INSTALL_COMMANDS[activeOS]}
                    </code>
                  </div>
                  <motion.button
                    onClick={handleCopy}
                    className="shrink-0 p-2 rounded-lg transition-colors duration-200"
                    style={{ background: "rgba(224,197,143,0.1)" }}
                    whileHover={{ background: "rgba(224,197,143,0.2)" } as never}
                    whileTap={{ scale: 0.9 }}
                    aria-label="Copy install command"
                  >
                    <AnimatePresence mode="wait">
                      {copied ? (
                        <motion.div
                          key="check"
                          initial={{ scale: 0.6, opacity: 0 }}
                          animate={{ scale: 1,   opacity: 1 }}
                          exit={{    scale: 0.6, opacity: 0 }}
                          transition={{ duration: 0.15 }}
                        >
                          <Check className="w-4 h-4" style={{ color: "#4ade80" }} />
                        </motion.div>
                      ) : (
                        <motion.div
                          key="copy"
                          initial={{ scale: 0.6, opacity: 0 }}
                          animate={{ scale: 1,   opacity: 1 }}
                          exit={{    scale: 0.6, opacity: 0 }}
                          transition={{ duration: 0.15 }}
                        >
                          <Copy className="w-4 h-4" style={{ color: "#D9CBC2" }} />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.button>
                </motion.div>
              </AnimatePresence>

              <p
                className="text-[10px] leading-relaxed"
                style={{ color: "rgba(217,203,194,0.4)" }}
              >
                Supports macOS 12+, Ubuntu 20.04+, Windows 11 · No account required
              </p>
            </div>
          </motion.div>

          {/* Right column — decorative orb */}
          <motion.div
            className="relative hidden lg:flex items-center justify-center"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1], delay: 0.15 }}
          >
            <div className="relative w-[380px] h-[380px]">

              {/* Outer spinning ring */}
              <motion.div
                className="absolute inset-0 rounded-full"
                style={{
                  border: "1px solid rgba(224,197,143,0.12)",
                  boxShadow: "0 0 60px rgba(60,80,125,0.2)",
                }}
                animate={{ rotate: 360 }}
                transition={{ duration: 40, repeat: Infinity, ease: "linear" }}
              >
                {/* Tick marks on ring */}
                {Array.from({ length: 12 }).map((_, i) => (
                  <div
                    key={i}
                    className="absolute w-1 h-1 rounded-full"
                    style={{
                      background: i % 3 === 0 ? "#E0C58F" : "rgba(217,203,194,0.3)",
                      top: "50%",
                      left: "50%",
                      transform: `rotate(${i * 30}deg) translateY(-188px) translate(-50%, -50%)`,
                    }}
                  />
                ))}
              </motion.div>

              {/* Middle ring */}
              <div
                className="absolute inset-10 rounded-full"
                style={{ border: "1px solid rgba(245,240,233,0.06)" }}
              />

              {/* Inner ring */}
              <motion.div
                className="absolute inset-20 rounded-full"
                style={{ border: "1px solid rgba(224,197,143,0.08)" }}
                animate={{ rotate: -360 }}
                transition={{ duration: 25, repeat: Infinity, ease: "linear" }}
              />

              {/* Radial spokes */}
              <div className="absolute inset-0 rounded-full overflow-hidden">
                <RadialSpokes count={60} />
              </div>

              {/* Central glowing orb */}
              <motion.div
                className="absolute inset-[30%] rounded-full flex flex-col items-center justify-center gap-2"
                style={{
                  background: "radial-gradient(circle at 40% 35%, rgba(60,80,125,0.9), rgba(17,34,80,0.95))",
                  border: "1px solid rgba(224,197,143,0.25)",
                  boxShadow:
                    "0 0 30px rgba(224,197,143,0.2), 0 0 80px rgba(60,80,125,0.4), inset 0 1px 0 rgba(245,240,233,0.12)",
                }}
                animate={{
                  boxShadow: [
                    "0 0 30px rgba(224,197,143,0.2), 0 0 80px rgba(60,80,125,0.4)",
                    "0 0 50px rgba(224,197,143,0.4), 0 0 120px rgba(60,80,125,0.6)",
                    "0 0 30px rgba(224,197,143,0.2), 0 0 80px rgba(60,80,125,0.4)",
                  ],
                }}
                transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
              >
                <BookOpen
                  className="w-7 h-7"
                  style={{ color: "#E0C58F" }}
                />
                <span
                  className="font-serif italic text-[10px] text-center leading-snug"
                  style={{ color: "rgba(245,240,233,0.55)" }}
                >
                  Intelligence<br />Evolved
                </span>
              </motion.div>

              {/* Floating satellite dots */}
              {[
                { angle: 30,  delay: 0,    label: "ReAct" },
                { angle: 150, delay: 0.8,  label: "HITL" },
                { angle: 270, delay: 1.6,  label: "SLMs" },
              ].map(({ angle, delay, label }) => {
                const rad = (angle * Math.PI) / 180;
                const r = 148;
                const x = Math.cos(rad) * r;
                const y = Math.sin(rad) * r;
                return (
                  <motion.div
                    key={label}
                    className="absolute flex flex-col items-center gap-1"
                    style={{
                      left: `calc(50% + ${x}px)`,
                      top:  `calc(50% + ${y}px)`,
                      transform: "translate(-50%, -50%)",
                    }}
                    initial={{ opacity: 0, scale: 0 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.5, delay: 0.8 + delay }}
                  >
                    <div
                      className="w-2.5 h-2.5 rounded-full"
                      style={{
                        background: "#E0C58F",
                        boxShadow: "0 0 12px rgba(224,197,143,0.6)",
                      }}
                    />
                    <span
                      className="text-[9px] font-semibold tracking-wider whitespace-nowrap"
                      style={{ color: "rgba(224,197,143,0.75)" }}
                    >
                      {label}
                    </span>
                  </motion.div>
                );
              })}
            </div>
          </motion.div>
        </div>

        {/* Scroll indicator */}
        <motion.div
          className="absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.8 }}
        >
          <span
            className="text-[9px] font-semibold tracking-[0.3em] uppercase"
            style={{ color: "rgba(217,203,194,0.35)" }}
          >
            Explore
          </span>
          <motion.div
            animate={{ y: [0, 6, 0] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          >
            <ChevronDown className="w-4 h-4" style={{ color: "rgba(224,197,143,0.35)" }} />
          </motion.div>
        </motion.div>
      </section>

      {/* ── Features section ── */}
      <section
        id="nous"
        className="relative z-10 px-6 md:px-12 py-24"
        style={{ background: "rgba(10,22,40,0.7)" }}
      >
        <div className="max-w-7xl mx-auto">

          <motion.div
            className="text-center mb-16 space-y-4"
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.7 }}
          >
            <Pill>Why Typus</Pill>
            <h2
              className="font-serif font-bold"
              style={{ fontSize: "clamp(2rem, 4vw, 3rem)", color: "#F5F0E9" }}
            >
              Built Different
            </h2>
            <p
              className="text-base max-w-lg mx-auto leading-relaxed"
              style={{ color: "rgba(217,203,194,0.65)" }}
            >
              Most agents are black boxes. Typus is transparent, auditable,
              and designed to keep you in control at every step.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <FeatureCard
              icon={Brain}
              title="Small Language Models"
              description="Run powerful reasoning locally with quantized SLMs — no cloud dependency, no data leaving your machine."
              delay={0}
            />
            <FeatureCard
              icon={Shield}
              title="Human-in-the-Loop"
              description="Every high-risk action pauses for your approval. You set the boundaries; Typus respects them — always."
              delay={0.12}
            />
            <FeatureCard
              icon={Zap}
              title="ReAct & Plan-Exec"
              description="Switch between reactive reasoning and structured plan-and-execute pipelines depending on your task complexity."
              delay={0.24}
            />
          </div>
        </div>
      </section>

      {/* ── Docs CTA ── */}
      <section id="docs" className="relative z-10 px-6 md:px-12 py-24">
        <div className="max-w-4xl mx-auto">
          <motion.div
            className="glass-card rounded-3xl p-10 md:p-14 text-center space-y-7 overflow-hidden relative"
            initial={{ opacity: 0, y: 40 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8 }}
          >
            {/* shimmer overlay */}
            <div className="absolute inset-0 animate-shimmer pointer-events-none" />

            <Pill>Documentation</Pill>
            <h2
              className="font-serif font-bold"
              style={{ fontSize: "clamp(1.8rem, 4vw, 2.8rem)", color: "#F5F0E9" }}
            >
              Everything you need<br />to get started
            </h2>
            <p className="text-base max-w-md mx-auto" style={{ color: "rgba(217,203,194,0.7)" }}>
              Guides, API references, example pipelines, and architecture
              deep-dives — all open and community-maintained.
            </p>
            <div className="flex flex-wrap justify-center gap-4 pt-2">
              <motion.a
                href="#"
                className="inline-flex items-center gap-2 px-7 py-3 rounded-full text-sm font-semibold transition-all"
                style={{
                  background: "linear-gradient(135deg, #E0C58F, #D9CBC2)",
                  color: "#112250",
                }}
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.97 }}
              >
                <BookOpen className="w-4 h-4" />
                Read the Docs
              </motion.a>
              <motion.a
                href="https://github.com/typus-ai/typus"
                className="inline-flex items-center gap-2 px-7 py-3 rounded-full text-sm font-semibold transition-all"
                style={{
                  background: "rgba(245,240,233,0.07)",
                  color: "#D9CBC2",
                  border: "1px solid rgba(217,203,194,0.2)",
                }}
                whileHover={{ background: "rgba(245,240,233,0.12)" } as never}
                whileTap={{ scale: 0.97 }}
              >
                <Github className="w-4 h-4" />
                View Source
              </motion.a>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer
        className="relative z-10 px-6 md:px-12 py-10 border-t"
        style={{ borderColor: "rgba(217,203,194,0.1)" }}
      >
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <span
            className="font-serif tracking-[0.2em] text-sm"
            style={{ color: "rgba(245,240,233,0.35)" }}
          >
            TYPUS
          </span>
          <p className="text-xs" style={{ color: "rgba(217,203,194,0.3)" }}>
            © {new Date().getFullYear()} Typus — Open Source, MIT License
          </p>
          <div className="flex items-center gap-6">
            {[
              ["GitHub", "https://github.com/typus-ai/typus"],
              ["Discord", "https://discord.gg/typus"],
              ["App", "/app"],
            ].map(([label, href]) => (
              <a
                key={label}
                href={href}
                className="text-xs font-medium tracking-wider transition-colors duration-300"
                style={{ color: "rgba(217,203,194,0.4)" }}
                onMouseEnter={(e) => (e.currentTarget.style.color = "#E0C58F")}
                onMouseLeave={(e) => (e.currentTarget.style.color = "rgba(217,203,194,0.4)")}
              >
                {label}
              </a>
            ))}
          </div>
        </div>
      </footer>

      {/* Bottom depth fade */}
      <div
        className="fixed bottom-0 left-0 right-0 h-20 pointer-events-none z-20"
        style={{ background: "linear-gradient(to top, #0A1628, transparent)" }}
      />
    </div>
  );
}