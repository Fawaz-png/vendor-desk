import type { Transition, Variants } from "motion/react";

/** Fast, snappy spring for gliding nav pills, tab indicators, and switches */
export const SPRING_SNAPPY: Transition = {
    type: "spring",
    stiffness: 460,
    damping: 30,
    mass: 0.75,
};

/** Playful bouncy spring for Pop-Bento cards and badges */
export const SPRING_BOUNCY: Transition = {
    type: "spring",
    stiffness: 380,
    damping: 22,
};

/** Smooth spring for stepped wizards and drawers */
export const SPRING_SMOOTH: Transition = {
    type: "spring",
    stiffness: 320,
    damping: 28,
};

/** Crisp entrance for page headers, KPI cards, and forms */
export const FADE_UP: Variants = {
    hidden: { opacity: 0, y: 14, scale: 0.98 },
    visible: {
        opacity: 1,
        y: 0,
        scale: 1,
        transition: { type: "spring", stiffness: 360, damping: 26 },
    },
};

/** Stagger wrapper so Bento tiles cascade in cleanly */
export const STAGGER_CONTAINER: Variants = {
    hidden: {},
    visible: {
        transition: {
            staggerChildren: 0.07,
        },
    },
};