import React, { useState, useEffect } from "react";

interface AppLogoSlotProps {
  size?: number;
  className?: string;
  logoUrl?: string;
  alt?: string;
}

/**
 * AppLogoSlot Component
 * Renders the organization's custom uploaded brand logo (synced via Settings -> Theme Colors)
 * or falls back to the minimalist sanctuary arch emblem.
 */
export const AppLogoSlot: React.FC<AppLogoSlotProps> = ({
  size = 24,
  className = "",
  logoUrl,
  alt = "Ministry Logo",
}) => {
  const [storedLogo, setStoredLogo] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return localStorage.getItem("cm_app_custom_logo");
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const refreshLogo = () => {
      try {
        setStoredLogo(localStorage.getItem("cm_app_custom_logo"));
      } catch {
        setStoredLogo(null);
      }
    };
    window.addEventListener("appLogoUpdated", refreshLogo);
    window.addEventListener("storage", refreshLogo);
    return () => {
      window.removeEventListener("appLogoUpdated", refreshLogo);
      window.removeEventListener("storage", refreshLogo);
    };
  }, []);

  const activeLogo = logoUrl || storedLogo;

  if (activeLogo) {
    return (
      <div
        className={`inline-flex items-center justify-center relative overflow-hidden rounded-xl ${className}`}
        style={{ width: size, height: size }}
        aria-label={alt}
      >
        <img
          src={activeLogo}
          alt={alt}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center justify-center relative ${className}`}
      style={{ width: size, height: size }}
      aria-label={alt}
    >
      <img
        src="/icon-192.svg?v=2"
        alt={alt}
        className="w-full h-full object-contain rounded-xl drop-shadow-sm"
      />
    </div>
  );
};

export default AppLogoSlot;
