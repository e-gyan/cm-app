import {
  AppSettings,
  CertificateBorderTheme,
  CertificateElementKey,
  CertificateTemplateConfig,
} from "../types";

export const ALL_CERTIFICATE_ELEMENTS: Array<{
  key: CertificateElementKey;
  label: string;
}> = [
  { key: "FESTIVE_RIBBON", label: "Festive Top Ribbon" },
  { key: "LOGO", label: "Church / Ministry Logo" },
  { key: "BRANCH_HEADER", label: "Branch Name Header" },
  { key: "CHURCH_UNIT", label: "Church Unit Subtitle (e.g. UJ)" },
  { key: "TITLE", label: "Certificate Heading" },
  { key: "PRESENTED_SUBTITLE", label: "Presented-To Line" },
  { key: "RECIPIENT_NAME", label: "Recipient Full Name" },
  { key: "AWARD_BADGE", label: "Award Category" },
  { key: "CATEGORY_DESCRIPTION", label: "Category Description" },
  { key: "CITATION", label: "Optional Extra Note" },
  { key: "SCRIPTURE_VERSE", label: "Scripture Verse Footer" },
  { key: "SIGNATURES", label: "Signatories and Year Footer" },
];

export const CERTIFICATE_THEME_PRESETS: Array<{
  id: CertificateBorderTheme;
  label: string;
  primaryColor: string;
  accentColor: string;
  ribbonDefault: string;
}> = [
  {
    id: "FESTIVE_CHRISTMAS",
    label: "Christmas Joy",
    primaryColor: "#065f46",
    accentColor: "#b91c1c",
    ribbonDefault: "Merry Christmas · Season of Joy",
  },
  {
    id: "ROYAL_GOLD",
    label: "Royal Gold",
    primaryColor: "#1e1b4b",
    accentColor: "#d97706",
    ribbonDefault: "Annual Excellence Honor",
  },
  {
    id: "APPLE_MINIMAL",
    label: "Apple Minimal",
    primaryColor: "#1d1d1f",
    accentColor: "#4f46e5",
    ribbonDefault: "Certificate of Excellence",
  },
  {
    id: "CLASSIC_INDIGO",
    label: "Classic Indigo",
    primaryColor: "#3730a3",
    accentColor: "#6366f1",
    ribbonDefault: "Children's Ministry Recognition",
  },
  {
    id: "EASTER_DAWN",
    label: "Easter Dawn",
    primaryColor: "#6d28d9",
    accentColor: "#d97706",
    ribbonDefault: "He Is Risen · Easter Celebration",
  },
  {
    id: "HARVEST_GOLD",
    label: "Harvest Gold",
    primaryColor: "#92400e",
    accentColor: "#065f46",
    ribbonDefault: "Season of Harvest and Thanksgiving",
  },
];

export const DEFAULT_CERTIFICATE_TEMPLATE: CertificateTemplateConfig = {
  borderTheme: "FESTIVE_CHRISTMAS",
  orientation: "landscape",
  backgroundTone: "WARM_IVORY",
  primaryColor: "#065f46",
  accentColor: "#b91c1c",
  logoUrl: "/love-economy-logo.png",
  logoMaxHeightPx: 70,
  ribbonText: "Merry Christmas · Season of Joy",
  branchHeaderOverride: "",
  headingText: "Certificate of Recognition",
  presentedSubtitle: "Presented with joy and gratitude to",
  categoryDescriptionOverride: "",
  scriptureVerse: "Proverbs 22:6: Train up a child in the way he should go.",
  showDateStamp: true,
  dateStampText: "",
  showLeadershipSignature: true,
  showShepherdSignature: true,
  elementOrder: [
    "FESTIVE_RIBBON",
    "LOGO",
    "BRANCH_HEADER",
    "CHURCH_UNIT",
    "TITLE",
    "PRESENTED_SUBTITLE",
    "RECIPIENT_NAME",
    "AWARD_BADGE",
    "CATEGORY_DESCRIPTION",
    "CITATION",
    "SCRIPTURE_VERSE",
    "SIGNATURES",
  ],
  visibleElements: {
    FESTIVE_RIBBON: true,
    LOGO: true,
    BRANCH_HEADER: true,
    CHURCH_UNIT: false,
    TITLE: true,
    PRESENTED_SUBTITLE: true,
    RECIPIENT_NAME: true,
    AWARD_BADGE: true,
    CATEGORY_DESCRIPTION: true,
    CITATION: false,
    SCRIPTURE_VERSE: false,
    SIGNATURES: true,
  },
};

export const resolveEffectiveCertificateTemplate = (
  settings: AppSettings | undefined,
  categoryId?: string,
  planFallback?: {
    logoUrl?: string;
    borderStyle?: "FESTIVE_CHRISTMAS" | "CLASSIC";
  },
): CertificateTemplateConfig => {
  const baseDefault = settings?.certificateDesign?.defaultTemplate;
  const catOverride =
    categoryId ? settings?.certificateDesign?.categoryOverrides?.[categoryId] : undefined;

  const merged: CertificateTemplateConfig = {
    ...DEFAULT_CERTIFICATE_TEMPLATE,
    ...(planFallback?.borderStyle === "CLASSIC"
      ? { borderTheme: "CLASSIC_INDIGO", primaryColor: "#3730a3", accentColor: "#6366f1" }
      : {}),
    ...(planFallback?.logoUrl ? { logoUrl: planFallback.logoUrl } : {}),
    ...(baseDefault || {}),
    ...(catOverride || {}),
    elementOrder:
      catOverride?.elementOrder ||
      baseDefault?.elementOrder ||
      DEFAULT_CERTIFICATE_TEMPLATE.elementOrder,
    visibleElements: {
      ...DEFAULT_CERTIFICATE_TEMPLATE.visibleElements,
      ...(baseDefault?.visibleElements || {}),
      ...(catOverride?.visibleElements || {}),
    },
  };

  // Ensure any newly introduced element keys exist in elementOrder in their natural position
  const nextOrder = [...merged.elementOrder];
  ALL_CERTIFICATE_ELEMENTS.forEach(({ key }) => {
    if (!nextOrder.includes(key)) {
      if (key === "CATEGORY_DESCRIPTION") {
        const badgeIdx = nextOrder.indexOf("AWARD_BADGE");
        if (badgeIdx >= 0) {
          nextOrder.splice(badgeIdx + 1, 0, key);
        } else {
          nextOrder.push(key);
        }
      } else {
        nextOrder.push(key);
      }
    }
  });
  merged.elementOrder = nextOrder;

  return merged;
};

export interface CertificateRenderItem {
  template: CertificateTemplateConfig;
  recipientName: string;
  branchName: string;
  churchUnitLabel: string;
  awardTitle: string;
  categoryDescription?: string;
  tierLabel?: string;
  citation: string;
  year: number;
  leadershipName: string;
  leadershipTitle: string;
  shepherdName: string;
  origin: string;
}

const escapeHtml = (s: string): string =>
  (s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const buildCornerArtSvg = (theme: CertificateBorderTheme, primary: string, accent: string, posClass: string): string => {
  if (theme === "FESTIVE_CHRISTMAS") {
    return `<svg class="corner-art ${posClass}" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M12 106 C 14 54, 54 14, 106 12" stroke="#d97706" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M20 96 C 22 58, 58 22, 96 20" stroke="${primary}" stroke-width="1.4" stroke-dasharray="3 4"/>
      <path d="M22 26 C 36 14, 56 18, 62 30 C 48 36, 32 36, 22 26 Z" fill="${primary}"/>
      <path d="M26 22 C 14 36, 18 56, 30 62 C 36 48, 36 32, 26 22 Z" fill="#047857"/>
      <path d="M52 16 C 64 8, 82 10, 88 20 C 76 26, 62 24, 52 16 Z" fill="#059669" opacity="0.9"/>
      <path d="M16 52 C 8 64, 10 82, 20 88 C 26 76, 24 62, 16 52 Z" fill="#059669" opacity="0.9"/>
      <circle cx="30" cy="30" r="6.5" fill="${accent}"/>
      <circle cx="41" cy="24" r="5" fill="#dc2626"/>
      <circle cx="24" cy="41" r="5" fill="#dc2626"/>
      <circle cx="28" cy="28" r="1.8" fill="#fecaca"/>
      <circle cx="72" cy="36" r="3" fill="#f59e0b"/>
      <circle cx="36" cy="72" r="3" fill="#f59e0b"/>
    </svg>`;
  }

  if (theme === "ROYAL_GOLD" || theme === "EASTER_DAWN" || theme === "HARVEST_GOLD") {
    return `<svg class="corner-art ${posClass}" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M10 100 L10 18 Q10 10 18 10 L100 10" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>
      <path d="M22 86 L22 26 Q22 22 26 22 L86 22" stroke="${primary}" stroke-width="1.5" opacity="0.7"/>
      <circle cx="22" cy="22" r="5" fill="${accent}"/>
      <path d="M36 16 L40 22 L36 28 L32 22 Z" fill="${accent}" opacity="0.85"/>
      <path d="M16 36 L22 40 L28 36 L22 32 Z" fill="${accent}" opacity="0.85"/>
    </svg>`;
  }

  return "";
};

export const buildSingleCertificateSectionHtml = (item: CertificateRenderItem): string => {
  const { template } = item;
  const primary = template.primaryColor || "#065f46";
  const accent = template.accentColor || "#b91c1c";
  const bgStyle =
    template.backgroundTone === "PURE_WHITE"
      ? "#ffffff"
      : template.backgroundTone === "SOFT_SLATE"
        ? "linear-gradient(145deg, #f8fafc 0%, #ffffff 55%, #f1f5f9 100%)"
        : "linear-gradient(135deg, #fffdf7 0%, #ffffff 50%, #fef9f2 100%)";

  const logoRaw = template.logoUrl || "/love-economy-logo.png";
  const resolvedLogoSrc =
    logoRaw.startsWith("data:") || logoRaw.startsWith("http")
      ? logoRaw
      : `${item.origin}${logoRaw.startsWith("/") ? "" : "/"}${logoRaw}`;

  const branchLine = (template.branchHeaderOverride || "").trim() || item.branchName;
  const dateStamp = (template.dateStampText || "").trim() || `${item.year} Christmas Awards`;

  const renderBlock = (key: CertificateElementKey): string => {
    if (!template.visibleElements[key]) return "";
    switch (key) {
      case "FESTIVE_RIBBON":
        return `<div class="cert-ribbon" style="background: linear-gradient(90deg, ${accent}, ${primary}); border-color: #f59e0b;">${escapeHtml(template.ribbonText || "Certificate of Excellence")}</div>`;
      case "LOGO":
        return `<img src="${resolvedLogoSrc}" alt="Logo" class="cert-logo" style="max-height: ${Math.max(36, Math.min(120, template.logoMaxHeightPx || 70))}px;" />`;
      case "BRANCH_HEADER":
        return `<div class="cert-org" style="color: ${primary};">${escapeHtml(branchLine.toUpperCase())}</div>`;
      case "CHURCH_UNIT":
        return `<div class="cert-unit">${escapeHtml(item.churchUnitLabel)}</div>`;
      case "TITLE":
        return `<h1 class="cert-heading">${escapeHtml(template.headingText || "Certificate of Recognition")}</h1>`;
      case "PRESENTED_SUBTITLE":
        return `<div class="cert-sub">${escapeHtml(template.presentedSubtitle || "Presented with joy and gratitude to")}</div>`;
      case "RECIPIENT_NAME":
        return `<div class="cert-name" style="color: ${accent}; border-bottom-color: ${primary}33;">${escapeHtml(item.recipientName)}</div>`;
      case "AWARD_BADGE":
        return `<div class="cert-badge" style="color: ${accent}; border-color: ${accent}66; background: ${accent}10;">${escapeHtml(item.awardTitle)}</div>`;
      case "CATEGORY_DESCRIPTION": {
        const desc = (template.categoryDescriptionOverride || "").trim() || (item.categoryDescription || "").trim();
        return desc ? `<p class="cert-cat-desc">${escapeHtml(desc)}</p>` : "";
      }
      case "CITATION":
        return item.citation?.trim()
          ? `<p class="cert-citation">${escapeHtml(item.citation.trim())}</p>`
          : "";
      case "SCRIPTURE_VERSE":
        return template.scriptureVerse?.trim()
          ? `<div class="cert-scripture">"${escapeHtml(template.scriptureVerse.trim())}"</div>`
          : "";
      case "SIGNATURES": {
        const blocks: string[] = [];
        if (template.showLeadershipSignature) {
          blocks.push(`<div class="sig-block">
            ${item.leadershipName ? `<div class="sig-name">${escapeHtml(item.leadershipName)}</div>` : `<div class="sig-spacer"></div>`}
            <div class="sig-line" style="border-top-color: ${accent};"></div>
            <span>${escapeHtml(item.leadershipTitle || "Ministry Leadership")}</span>
          </div>`);
        }
        if (template.showDateStamp) {
          blocks.push(`<div class="cert-year" style="color: ${primary};">${escapeHtml(dateStamp)}</div>`);
        }
        if (template.showShepherdSignature) {
          blocks.push(`<div class="sig-block">
            ${item.shepherdName ? `<div class="sig-name">${escapeHtml(item.shepherdName)}</div>` : `<div class="sig-spacer"></div>`}
            <div class="sig-line" style="border-top-color: ${accent};"></div>
            <span>Assigned Shepherd</span>
          </div>`);
        }
        return blocks.length > 0 ? `<div class="cert-footer">${blocks.join("")}</div>` : "";
      }
      default:
        return "";
    }
  };

  const frameClass =
    template.borderTheme === "APPLE_MINIMAL"
      ? "cert-minimal"
      : template.borderTheme === "CLASSIC_INDIGO"
        ? "cert-classic"
        : "cert-ornate";

  const ornateBorderStyle =
    frameClass === "cert-ornate"
      ? `background: ${bgStyle}; border: 5px solid ${primary}; box-shadow: inset 0 0 0 4px #ffffff, inset 0 0 0 7px ${accent}, inset 0 0 0 11px #fffdf7, inset 0 0 0 13px #d97706;`
      : frameClass === "cert-classic"
        ? `background: ${bgStyle}; border: 8px double ${primary};`
        : `background: ${bgStyle}; border: 1.5px solid rgba(15,23,42,0.14); box-shadow: 0 20px 50px -20px rgba(15,23,42,0.15);`;

  return `
    <section class="cert-page ${template.orientation === "portrait" ? "is-portrait" : "is-landscape"}">
      <div class="cert-frame ${frameClass}" style="${ornateBorderStyle}">
        ${buildCornerArtSvg(template.borderTheme, primary, accent, "tl")}
        ${buildCornerArtSvg(template.borderTheme, primary, accent, "tr")}
        ${buildCornerArtSvg(template.borderTheme, primary, accent, "bl")}
        ${buildCornerArtSvg(template.borderTheme, primary, accent, "br")}
        <div class="cert-inner" style="${frameClass === "cert-ornate" ? `border: 1.5px dashed ${accent}66;` : ""}">
          ${template.elementOrder.map(renderBlock).join("")}
        </div>
      </div>
    </section>
  `;
};

export const buildPrintableCertificatesDocument = (
  items: CertificateRenderItem[],
  docTitle: string,
): string => {
  const firstOrientation = items[0]?.template.orientation || "landscape";
  return `<!DOCTYPE html>
  <html>
    <head>
      <meta charset="UTF-8" />
      <title>${escapeHtml(docTitle)}</title>
      <style>
        @page { size: ${firstOrientation}; margin: 0.35in; }
        * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; box-sizing: border-box; }
        body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Arial, sans-serif; color: #1d1d1f; background: #f5f5f7; }
        .cert-page { page-break-after: always; display: flex; align-items: center; justify-content: center; min-height: 93vh; padding: 12px; }
        .cert-frame { position: relative; width: 100%; max-width: 980px; border-radius: 26px; padding: 16px; overflow: hidden; }
        .cert-page.is-portrait .cert-frame { max-width: 720px; min-height: 920px; display: flex; align-items: stretch; }
        .cert-inner { position: relative; z-index: 2; width: 100%; border-radius: 16px; padding: 28px 52px 32px; text-align: center; display: flex; flex-direction: column; align-items: center; justify-content: center; }
        .corner-art { position: absolute; width: 104px; height: 104px; z-index: 3; pointer-events: none; }
        .corner-art.tl { top: 10px; left: 10px; }
        .corner-art.tr { top: 10px; right: 10px; transform: scaleX(-1); }
        .corner-art.bl { bottom: 10px; left: 10px; transform: scaleY(-1); }
        .corner-art.br { bottom: 10px; right: 10px; transform: scale(-1, -1); }
        .cert-ribbon { display: inline-block; color: #fef3c7; font-size: 11px; font-weight: 800; letter-spacing: 0.16em; text-transform: uppercase; padding: 5px 18px; border-radius: 999px; border: 1px solid #f59e0b; margin-bottom: 12px; }
        .cert-logo { max-width: 260px; width: auto; height: auto; object-fit: contain; margin: 0 auto 10px; display: block; }
        .cert-org { font-size: 12px; font-weight: 800; letter-spacing: 0.16em; margin-bottom: 4px; }
        .cert-unit { font-size: 11px; font-weight: 700; color: #64748b; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 8px; }
        .cert-heading { font-size: 34px; font-weight: 800; letter-spacing: -0.025em; margin: 2px 0 6px; color: #0f172a; }
        .cert-sub { font-size: 14px; color: #64748b; margin-bottom: 10px; }
        .cert-name { font-size: 36px; font-weight: 800; margin: 4px 0 14px; border-bottom: 2px solid #e0e7ff; display: inline-block; padding: 0 28px 6px; }
        .cert-badge { display: inline-block; border: 1.5px solid; padding: 7px 20px; border-radius: 999px; font-size: 15px; font-weight: 800; margin: 4px 0 10px; }
        .cert-cat-desc { font-size: 14px; line-height: 1.55; color: #334155; max-width: 650px; margin: 0 auto 14px; font-weight: 500; }
        .cert-citation { font-size: 13px; line-height: 1.5; color: #475569; max-width: 650px; margin: 0 auto 14px; }
        .cert-scripture { font-size: 12px; font-style: italic; color: #64748b; margin: 0 auto 18px; max-width: 620px; }
        .cert-footer { width: 100%; display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; margin-top: 14px; font-size: 12px; color: #64748b; }
        .sig-block { min-width: 190px; text-align: center; flex: 1; }
        .sig-name { font-size: 14px; font-weight: 700; color: #1e293b; margin-bottom: 4px; }
        .sig-spacer { height: 20px; }
        .sig-line { width: 190px; border-top: 1.5px solid #94a3b8; margin: 0 auto 6px; }
        .cert-year { font-weight: 800; font-size: 13px; padding-bottom: 4px; white-space: nowrap; }
      </style>
    </head>
    <body>${items.map(buildSingleCertificateSectionHtml).join("")}<script>window.onload = function() { window.print(); };</script></body>
  </html>`;
};
