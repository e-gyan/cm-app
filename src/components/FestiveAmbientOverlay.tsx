import React from "react";
import { ActiveFestiveTheme } from "../lib/festiveSeasons";

interface FestiveAmbientOverlayProps {
  theme: ActiveFestiveTheme;
  enabled: boolean;
}

const PARTICLES = [
  { left: "6%", size: 6, dur: "13s", delay: "0s" },
  { left: "14%", size: 4, dur: "16s", delay: "2.4s" },
  { left: "23%", size: 7, dur: "14s", delay: "1.1s" },
  { left: "34%", size: 5, dur: "17s", delay: "4.2s" },
  { left: "44%", size: 6, dur: "15s", delay: "0.8s" },
  { left: "55%", size: 4, dur: "18s", delay: "3.1s" },
  { left: "66%", size: 7, dur: "13.5s", delay: "1.9s" },
  { left: "77%", size: 5, dur: "16.5s", delay: "5.0s" },
  { left: "86%", size: 6, dur: "14.5s", delay: "2.7s" },
  { left: "94%", size: 4, dur: "17.5s", delay: "0.4s" },
];

export const FestiveAmbientOverlay: React.FC<FestiveAmbientOverlayProps> = ({
  theme,
  enabled,
}) => {
  if (!enabled || theme.id === "NONE" || theme.particleType === "NONE") {
    return null;
  }

  const isSnow = theme.particleType === "SNOW";
  const particleColor = isSnow
    ? "rgba(255, 255, 255, 0.88)"
    : theme.particleType === "DAWN_RAY"
      ? "rgba(217, 119, 6, 0.38)"
      : "rgba(234, 179, 8, 0.48)";

  return (
    <div
      className="fixed inset-0 pointer-events-none overflow-hidden z-[5]"
      aria-hidden="true"
    >
      {PARTICLES.map((p, idx) => (
        <span
          key={idx}
          className="cm-snow-particle absolute -top-4 rounded-full"
          style={{
            left: p.left,
            width: `${p.size}px`,
            height: `${p.size}px`,
            backgroundColor: particleColor,
            boxShadow: isSnow
              ? "0 0 6px rgba(153, 27, 27, 0.22), 0 0 8px rgba(255,255,255,0.9)"
              : `0 0 10px ${particleColor}`,
            animationDuration: p.dur,
            animationDelay: p.delay,
          }}
        />
      ))}
    </div>
  );
};
