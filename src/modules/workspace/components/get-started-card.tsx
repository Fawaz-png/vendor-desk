"use client";

import Link from "next/link";
import { motion } from "motion/react";
import {
  ArrowRight,
  Check,
  Package,
  ReceiptText,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { FADE_UP, SPRING_BOUNCY, SPRING_SNAPPY } from "@/shared/lib/motion";

type GetStartedCardProps = {
  productsCount: number;
  ordersCount: number;
  ledgerEntriesCount: number;
};

export function GetStartedCard({
  productsCount,
  ordersCount,
  ledgerEntriesCount,
}: GetStartedCardProps) {
  const steps = [
    {
      id: "workspace",
      title: "Create your workspace",
      description: "Accounts, channels & P&L categories are ready.",
      done: true,
      href: "/settings",
      icon: Sparkles,
      badge: "Done",
    },
    {
      id: "product",
      title: "Add your first product or service",
      description: "Set selling price, cost price & stock alerts.",
      done: productsCount > 0,
      href: "/products",
      icon: Package,
      badge: "Sprint 2",
    },
    {
      id: "order",
      title: "Capture your first DM order",
      description: "Generate an order code & branded receipt.",
      done: ordersCount > 0,
      href: "/orders",
      icon: ShoppingBag,
      badge: "Sprint 3",
    },
    {
      id: "ledger",
      title: "Record a payment or expense",
      description: "Watch your live bank balance & profit update.",
      done: ledgerEntriesCount > 0,
      href: "/ledger",
      icon: ReceiptText,
      badge: "Sprint 4",
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const progressPercent = Math.round((completedCount / steps.length) * 100);

  return (
    <motion.div
      variants={FADE_UP}
      initial="hidden"
      animate="visible"
      className="bento-card relative overflow-hidden rounded-3xl border-2 border-zinc-950/15 bg-card p-6"
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        {/* Left: Copy + Progress */}
        <div className="flex-1 space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-950 bg-[#C7F954] px-3 py-1 text-xs font-bold text-zinc-950">
              <Sparkles className="h-3.5 w-3.5" />
              Setup Checklist
            </span>
            <span className="money text-xs font-semibold text-muted-foreground">
              {completedCount} of {steps.length} complete ({progressPercent}%)
            </span>
          </div>

          <div>
            <h2 className="font-display text-xl font-bold tracking-tight text-foreground">
              Get your business rolling
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Each milestone ticks itself off automatically as you start using
              VendorDesk.
            </p>
          </div>

          {/* Animated Progress Track */}
          <div className="h-2.5 w-full max-w-md overflow-hidden rounded-full border border-zinc-950/15 bg-muted">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${progressPercent}%` }}
              transition={SPRING_SNAPPY}
              className="h-full rounded-full bg-primary"
            />
          </div>
        </div>

        {/* Right: Custom Animated Vector Illustration */}
        <div className="hidden shrink-0 lg:block" aria-hidden="true">
          <motion.svg
            width="148"
            height="112"
            viewBox="0 0 148 112"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            animate={{ y: [0, -4, 0] }}
            transition={{ duration: 3.6, repeat: Infinity, ease: "easeInOut" }}
          >
            {/* Soft Indigo Backdrop Blob */}
            <rect
              x="12"
              y="14"
              width="124"
              height="88"
              rx="22"
              fill="#EEF2FF"
            />
            {/* Floating Receipt Slip */}
            <motion.g
              initial={{ y: 8, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={SPRING_BOUNCY}
            >
              <rect
                x="34"
                y="18"
                width="68"
                height="76"
                rx="14"
                fill="#FFFFFF"
                stroke="#09090B"
                strokeWidth="2.5"
              />
              {/* Receipt Header Pill */}
              <rect
                x="45"
                y="30"
                width="30"
                height="7"
                rx="3.5"
                fill="#4F46E5"
              />
              {/* Receipt Lines */}
              <rect
                x="45"
                y="45"
                width="46"
                height="5"
                rx="2.5"
                fill="#E4E4E7"
              />
              <rect
                x="45"
                y="56"
                width="36"
                height="5"
                rx="2.5"
                fill="#E4E4E7"
              />
              {/* Total Highlight Bar */}
              <rect
                x="45"
                y="70"
                width="46"
                height="12"
                rx="6"
                fill="#C7F954"
                stroke="#09090B"
                strokeWidth="1.8"
              />
            </motion.g>

            {/* Floating Check Badge */}
            <motion.g
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: 0.2, ...SPRING_BOUNCY }}
            >
              <circle
                cx="106"
                cy="30"
                r="16"
                fill="#C7F954"
                stroke="#09090B"
                strokeWidth="2.5"
              />
              <motion.path
                d="M99 30.5L103.5 35L113 25.5"
                stroke="#09090B"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ delay: 0.35, duration: 0.4 }}
              />
            </motion.g>
          </motion.svg>
        </div>
      </div>

      {/* 4 Interactive Milestone Tiles */}
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <Link
              key={step.id}
              href={step.href}
              className={`group flex flex-col justify-between rounded-2xl border-2 p-4 transition-all hover:-translate-y-0.5 ${
                step.done
                  ? "border-emerald-600/25 bg-emerald-50/50"
                  : "border-border bg-background/60 hover:border-primary/40 hover:bg-card"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-xl border-2 ${
                    step.done
                      ? "border-zinc-950 bg-[#C7F954] text-zinc-950"
                      : "border-border bg-card text-primary group-hover:border-primary/40"
                  }`}
                >
                  {step.done ? (
                    <Check className="h-4 w-4 stroke-[2.8]" />
                  ) : (
                    <Icon className="h-4 w-4" />
                  )}
                </div>

                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    step.done
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {step.done ? "Done" : step.badge}
                </span>
              </div>

              <div className="mt-4 space-y-1">
                <p
                  className={`flex items-center gap-1 text-sm font-semibold ${
                    step.done
                      ? "text-foreground/80 line-through decoration-emerald-600/50"
                      : "text-foreground"
                  }`}
                >
                  {step.title}
                  {!step.done && (
                    <ArrowRight className="h-3.5 w-3.5 opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100" />
                  )}
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {step.description}
                </p>
              </div>
            </Link>
          );
        })}
      </div>
    </motion.div>
  );
}