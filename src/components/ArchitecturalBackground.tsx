import React from 'react';

/**
 * CNW Workforce — Lightweight Architectural Motion Background (HR Manager & CEO Only)
 * Layer 1: Predominantly pure white (#FFFFFF) canvas (85-95% bright white)
 * Layer 2: Subtle moving white & soft ice-blue sky mist/clouds near the top (CSS transform only)
 * Layer 3: Minimal CNW Peacock Blue (#006D77) architectural building outlines around edges & lower corners
 * Zero videos, zero WebGL/canvas loops, zero external libraries, respects prefers-reduced-motion.
 */
export const ArchitecturalBackground: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none bg-white"
    >
      {/* Layer 1: Bright white sky with whisper-soft ice-blue atmospheric wash at very top */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(232, 248, 250, 0.55) 0%, rgba(255, 255, 255, 0.96) 28%, #FFFFFF 65%, rgba(232, 248, 250, 0.35) 100%)',
        }}
      />

      {/* Layer 2: Soft slowly moving sky & cloud mist near the top */}
      <div className="cnw-cloud-layer-1 absolute top-0 left-0 w-[200%] h-64 opacity-75" />
      <div className="cnw-cloud-layer-2 absolute top-6 left-0 w-[200%] h-52 opacity-60" />

      {/* Layer 3A: Left-edge minimal commercial building outlines (Peacock Blue linework) */}
      <svg
        className="cnw-arch-parallax-left absolute bottom-0 left-0 w-[340px] sm:w-[440px] lg:w-[540px] h-[72vh] max-h-[680px] opacity-80 sm:opacity-100"
        viewBox="0 0 540 680"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="xMinYMax meet"
      >
        {/* Subtle blueprint perspective baseline */}
        <line x1="0" y1="660" x2="520" y2="660" stroke="#006D77" strokeOpacity="0.14" strokeWidth="1" />
        <line x1="0" y1="620" x2="420" y2="620" stroke="#00A6B5" strokeOpacity="0.10" strokeWidth="0.75" strokeDasharray="4 6" />

        {/* Tall Left Commercial Tower (wireframe + subtle glass tint) */}
        <rect x="18" y="130" width="118" height="530" fill="#E8F8FA" fillOpacity="0.22" stroke="#006D77" strokeOpacity="0.20" strokeWidth="1.1" />
        <line x1="18" y1="130" x2="136" y2="102" stroke="#006D77" strokeOpacity="0.20" strokeWidth="1.1" />
        <line x1="136" y1="102" x2="136" y2="660" stroke="#006D77" strokeOpacity="0.18" strokeWidth="1" />
        {/* Architectural floor slabs & mullions */}
        <g stroke="#006D77" strokeOpacity="0.11" strokeWidth="0.75">
          <line x1="48" y1="124" x2="48" y2="660" />
          <line x1="78" y1="116" x2="78" y2="660" />
          <line x1="108" y1="109" x2="108" y2="660" />
          <line x1="18" y1="210" x2="136" y2="210" />
          <line x1="18" y1="280" x2="136" y2="280" />
          <line x1="18" y1="350" x2="136" y2="350" />
          <line x1="18" y1="420" x2="136" y2="420" />
          <line x1="18" y1="490" x2="136" y2="490" />
          <line x1="18" y1="560" x2="136" y2="560" />
        </g>

        {/* Mid-height Stepped Office Block */}
        <polygon
          points="136,275 232,275 232,660 136,660"
          fill="#FFFFFF"
          fillOpacity="0.55"
          stroke="#007F9E"
          strokeOpacity="0.18"
          strokeWidth="1"
        />
        <g stroke="#007F9E" strokeOpacity="0.10" strokeWidth="0.7">
          <line x1="168" y1="275" x2="168" y2="660" />
          <line x1="200" y1="275" x2="200" y2="660" />
          <line x1="136" y1="335" x2="232" y2="335" />
          <line x1="136" y1="395" x2="232" y2="395" />
          <line x1="136" y1="455" x2="232" y2="455" />
          <line x1="136" y1="515" x2="232" y2="515" />
          <line x1="136" y1="575" x2="232" y2="575" />
        </g>

        {/* Lower Foreground Pavilion (fades cleanly toward white center) */}
        <rect x="232" y="450" width="128" height="210" fill="#E8F8FA" fillOpacity="0.16" stroke="#00A6B5" strokeOpacity="0.15" strokeWidth="0.9" />
        <line x1="232" y1="450" x2="360" y2="478" stroke="#00A6B5" strokeOpacity="0.14" strokeWidth="0.85" />
        <line x1="274" y1="460" x2="274" y2="660" stroke="#00A6B5" strokeOpacity="0.09" strokeWidth="0.7" />
        <line x1="316" y1="469" x2="316" y2="660" stroke="#00A6B5" strokeOpacity="0.09" strokeWidth="0.7" />

        {/* Subtle Animated Light Reflection Lines along structure */}
        <line
          className="cnw-line-glint"
          x1="136"
          y1="102"
          x2="136"
          y2="660"
          stroke="#4DD0D1"
          strokeOpacity="0.45"
          strokeWidth="1.4"
          strokeDasharray="60 480"
        />
        <line
          className="cnw-line-glint-slow"
          x1="18"
          y1="130"
          x2="136"
          y2="102"
          stroke="#00A6B5"
          strokeOpacity="0.4"
          strokeWidth="1.4"
          strokeDasharray="40 160"
        />
      </svg>

      {/* Layer 3B: Right-edge minimal architectural skyline (hidden on very small phones for pure white clarity) */}
      <svg
        className="hidden md:block cnw-arch-parallax-right absolute bottom-0 right-0 w-[440px] lg:w-[560px] h-[74vh] max-h-[700px]"
        viewBox="0 0 560 700"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="xMaxYMax meet"
      >
        {/* Baseline */}
        <line x1="40" y1="680" x2="560" y2="680" stroke="#006D77" strokeOpacity="0.14" strokeWidth="1" />
        <line x1="120" y1="640" x2="560" y2="640" stroke="#00A6B5" strokeOpacity="0.10" strokeWidth="0.75" strokeDasharray="4 6" />

        {/* Tall Right Angled Glass Tower */}
        <polygon
          points="415,96 540,136 540,680 415,680"
          fill="#E8F8FA"
          fillOpacity="0.24"
          stroke="#006D77"
          strokeOpacity="0.20"
          strokeWidth="1.1"
        />
        <g stroke="#006D77" strokeOpacity="0.11" strokeWidth="0.75">
          <line x1="446" y1="106" x2="446" y2="680" />
          <line x1="478" y1="116" x2="478" y2="680" />
          <line x1="509" y1="126" x2="509" y2="680" />
          <line x1="415" y1="190" x2="540" y2="190" />
          <line x1="415" y1="260" x2="540" y2="260" />
          <line x1="415" y1="330" x2="540" y2="330" />
          <line x1="415" y1="400" x2="540" y2="400" />
          <line x1="415" y1="470" x2="540" y2="470" />
          <line x1="415" y1="540" x2="540" y2="540" />
          <line x1="415" y1="610" x2="540" y2="610" />
        </g>

        {/* Secondary Structural Tower */}
        <rect x="305" y="250" width="110" height="430" fill="#FFFFFF" fillOpacity="0.6" stroke="#007F9E" strokeOpacity="0.17" strokeWidth="1" />
        <g stroke="#007F9E" strokeOpacity="0.10" strokeWidth="0.7">
          <line x1="342" y1="250" x2="342" y2="680" />
          <line x1="378" y1="250" x2="378" y2="680" />
          <line x1="305" y1="320" x2="415" y2="320" />
          <line x1="305" y1="390" x2="415" y2="390" />
          <line x1="305" y1="460" x2="415" y2="460" />
          <line x1="305" y1="530" x2="415" y2="530" />
          <line x1="305" y1="600" x2="415" y2="600" />
        </g>

        {/* Architectural Blueprint Elevation Markers & Low Pavilion */}
        <rect x="195" y="470" width="110" height="210" fill="#E8F8FA" fillOpacity="0.14" stroke="#00A6B5" strokeOpacity="0.14" strokeWidth="0.85" />
        <line x1="195" y1="470" x2="305" y2="442" stroke="#00A6B5" strokeOpacity="0.14" strokeWidth="0.85" />
        <line x1="250" y1="456" x2="250" y2="680" stroke="#00A6B5" strokeOpacity="0.09" strokeWidth="0.7" />

        {/* Subtle Animated Light Reflection */}
        <line
          className="cnw-line-glint-slow"
          x1="415"
          y1="96"
          x2="415"
          y2="680"
          stroke="#4DD0D1"
          strokeOpacity="0.45"
          strokeWidth="1.4"
          strokeDasharray="70 520"
        />
      </svg>

      {/* Layer 3C: Minimal Top-Right Blueprint Dimension Accent */}
      <svg
        className="hidden lg:block absolute top-14 right-6 w-56 h-24 opacity-60"
        viewBox="0 0 220 96"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <line x1="20" y1="24" x2="205" y2="24" stroke="#006D77" strokeOpacity="0.14" strokeWidth="0.8" />
        <line x1="205" y1="12" x2="205" y2="76" stroke="#006D77" strokeOpacity="0.14" strokeWidth="0.8" />
        <circle cx="205" cy="24" r="3" fill="#00A6B5" fillOpacity="0.28" />
        <line x1="90" y1="44" x2="205" y2="44" stroke="#00A6B5" strokeOpacity="0.12" strokeWidth="0.7" strokeDasharray="3 5" />
      </svg>
    </div>
  );
};
