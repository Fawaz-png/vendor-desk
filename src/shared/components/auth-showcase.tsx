"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
    ArrowDownLeft,
    ArrowUpRight,
    Clock,
    Layers,
} from "lucide-react";
import { SPRING_SMOOTH } from "@/shared/lib/motion";

const LIVE_FEED = [
    {
        id: "ORD-1042",
        title: "Amaka Okafor",
        subtitle: "Order payment · Bank transfer",
        amount: "+₦38,000",
        type: "in" as const,
        netProfit: "₦482,500",
        moneyIn: "₦710,000",
        moneyOut: "₦227,500",
    },
    {
        id: "EXP-209",
        title: "Packaging & Boxes",
        subtitle: "Expense · Paid in full",
        amount: "-₦18,500",
        type: "out" as const,
        netProfit: "₦464,000",
        moneyIn: "₦710,000",
        moneyOut: "₦246,000",
    },
    {
        id: "ORD-1043",
        title: "Tunde Bakare",
        subtitle: "Part-paid · Balance ₦12,000",
        amount: "+₦25,000",
        type: "partial" as const,
        netProfit: "₦489,000",
        moneyIn: "₦735,000",
        moneyOut: "₦246,000",
    },
];

export function AuthShowcase() {
    const [index, setIndex] = useState(0);

    useEffect(() => {
        const timer = setInterval(() => {
            setIndex((prev) => (prev + 1) % LIVE_FEED.length);
        }, 3600);
        return () => clearInterval(timer);
    }, []);

    const current = LIVE_FEED[index];

    return (
        <div className="relative hidden flex-col justify-between overflow-hidden bg-[#18181B] p-10 text-[#FAF9F7] lg:flex">
            {/* Subtle ambient warmth */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[#6D28D9]/15 blur-3xl"
            />
            <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-32 -left-24 h-80 w-80 rounded-full bg-emerald-600/10 blur-3xl"
            />

            {/* Brand Wordmark */}
            <div className="relative z-10 flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FAF9F7] text-[#18181B]">
                    <Layers className="h-4 w-4 stroke-[2.2]" />
                </div>
                <span className="text-base font-semibold tracking-tight text-white">
                    VendorDesk
                </span>
            </div>

            {/* Main Editorial Copy + Calm Live Preview */}
            <div className="relative z-10 my-auto max-w-md space-y-8">
                <div className="space-y-3">
                    <h1 className="text-3xl font-semibold leading-tight tracking-tight text-white">
                        Orders, spending, and what your business keeps in one place.
                    </h1>
                    <p className="text-sm leading-relaxed text-zinc-400">
                        Keep customer orders, send clear receipts, track unpaid balances,
                        and see what may be left after item costs—without spreadsheets.
                    </p>
                </div>

                {/* Live Money Summary Preview Card */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-sm">
                    <div className="flex items-center justify-between border-b border-white/10 pb-4">
                        <div>
                            <p className="text-xs text-zinc-400">Money left this month</p>
                            <div className="mt-1 h-8 overflow-hidden">
                                <AnimatePresence mode="wait">
                                    <motion.p
                                        key={current.netProfit}
                                        initial={{ y: 12, opacity: 0 }}
                                        animate={{ y: 0, opacity: 1 }}
                                        exit={{ y: -12, opacity: 0 }}
                                        transition={SPRING_SMOOTH}
                                        className="money text-2xl font-semibold tracking-tight text-white"
                                    >
                                        {current.netProfit}
                                    </motion.p>
                                </AnimatePresence>
                            </div>
                        </div>

                        <div className="flex gap-4 text-right">
                            <div>
                                <p className="text-[11px] text-zinc-400">Money in</p>
                                <p className="money mt-0.5 text-xs font-medium text-emerald-400">
                                    {current.moneyIn}
                                </p>
                            </div>
                            <div>
                                <p className="text-[11px] text-zinc-400">Money out</p>
                                <p className="money mt-0.5 text-xs font-medium text-rose-400">
                                    {current.moneyOut}
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Live Cycling Transaction Row */}
                    <div className="mt-4 h-12 overflow-hidden">
                        <AnimatePresence mode="wait">
                            <motion.div
                                key={current.id}
                                initial={{ opacity: 0, y: 14 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -14 }}
                                transition={SPRING_SMOOTH}
                                className="flex items-center justify-between"
                            >
                                <div className="flex items-center gap-3">
                                    <span
                                        className={`flex h-8 w-8 items-center justify-center rounded-full ${current.type === "in"
                                                ? "bg-emerald-500/15 text-emerald-400"
                                                : current.type === "out"
                                                    ? "bg-rose-500/15 text-rose-400"
                                                    : "bg-amber-500/15 text-amber-400"
                                            }`}
                                    >
                                        {current.type === "in" ? (
                                            <ArrowDownLeft className="h-4 w-4" />
                                        ) : current.type === "out" ? (
                                            <ArrowUpRight className="h-4 w-4" />
                                        ) : (
                                            <Clock className="h-4 w-4" />
                                        )}
                                    </span>
                                    <div>
                                        <p className="text-xs font-medium text-zinc-100">
                                            <span className="font-mono text-zinc-400">
                                                {current.id}
                                            </span>{" "}
                                            · {current.title}
                                        </p>
                                        <p className="text-[11px] text-zinc-400">
                                            {current.subtitle}
                                        </p>
                                    </div>
                                </div>

                                <span
                                    className={`money text-xs font-medium ${current.type === "out"
                                            ? "text-rose-400"
                                            : current.type === "partial"
                                                ? "text-amber-300"
                                                : "text-emerald-400"
                                        }`}
                                >
                                    {current.amount}
                                </span>
                            </motion.div>
                        </AnimatePresence>
                    </div>
                </div>
            </div>

            {/* Quiet Footer */}
            <p className="relative z-10 text-xs text-zinc-500">
                Built for everyday commerce across chat and web.
            </p>
        </div>
    );
}