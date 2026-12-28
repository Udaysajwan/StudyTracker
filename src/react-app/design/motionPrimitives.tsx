import type { ReactNode } from "react";
import { motion, type HTMLMotionProps } from "motion/react";

export const SPRING_PRESS = {
  type: "spring" as const,
  stiffness: 420,
  damping: 26,
  mass: 0.7,
};

export const EASE_IOS = [0.22, 1, 0.36, 1] as const;

interface GlassCardProps extends HTMLMotionProps<"div"> {
  children: ReactNode;
  delay?: number;
}

export function GlassCard({
  children,
  delay = 0,
  className = "",
  ...rest
}: GlassCardProps) {
  return (
    <motion.div
      className={`ios-card ${className}`}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, delay, ease: EASE_IOS }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

interface SpringButtonProps extends HTMLMotionProps<"button"> {
  children: ReactNode;
  variant?: "primary" | "glass" | "ghost";
}

export function SpringButton({
  children,
  variant = "glass",
  className = "",
  type = "button",
  ...rest
}: SpringButtonProps) {
  return (
    <motion.button
      type={type}
      className={`ios-btn ios-btn-${variant} ${className}`}
      whileTap={{ scale: 0.94 }}
      whileHover={{ y: -1 }}
      transition={SPRING_PRESS}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

export function SuccessTick({ size = 18 }: { size?: number }) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      initial={{ scale: 0.6, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={SPRING_PRESS}
    >
      <motion.path
        d="M5 13l4.5 4.5L19 7"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.28, ease: EASE_IOS }}
      />
    </motion.svg>
  );
}

export function PageTransition({
  children,
  pageKey,
}: {
  children: ReactNode;
  pageKey: string;
}) {
  return (
    <motion.div
      key={pageKey}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.28, ease: EASE_IOS }}
    >
      {children}
    </motion.div>
  );
}
