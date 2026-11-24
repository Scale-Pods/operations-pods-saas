import React from 'react';

export const LiquidBackground: React.FC = () => {
  return (
    <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
      {/* Base deep background */}
      <div className="absolute inset-0 bg-[#080c14]" />

      {/* Iridescent animated mesh blobs */}
      <div 
        className="absolute top-[-10%] left-[-10%] w-[55vw] h-[55vw] rounded-full opacity-35 mix-blend-screen filter blur-[110px] animate-liquid-blob"
        style={{
          background: 'radial-gradient(circle, rgba(0, 242, 254, 0.45) 0%, rgba(79, 172, 254, 0.25) 50%, transparent 75%)',
          animationDuration: '24s'
        }}
      />
      <div 
        className="absolute top-[20%] right-[-5%] w-[50vw] h-[50vw] rounded-full opacity-30 mix-blend-screen filter blur-[120px] animate-liquid-blob"
        style={{
          background: 'radial-gradient(circle, rgba(157, 78, 221, 0.4) 0%, rgba(247, 37, 133, 0.25) 50%, transparent 75%)',
          animationDuration: '28s',
          animationDelay: '-6s'
        }}
      />
      <div 
        className="absolute bottom-[-15%] left-[20%] w-[60vw] h-[55vw] rounded-full opacity-25 mix-blend-screen filter blur-[130px] animate-liquid-blob"
        style={{
          background: 'radial-gradient(circle, rgba(16, 185, 129, 0.35) 0%, rgba(0, 242, 254, 0.2) 50%, transparent 80%)',
          animationDuration: '32s',
          animationDelay: '-12s'
        }}
      />

      {/* Subtle specular grid overlay */}
      <div 
        className="absolute inset-0 opacity-[0.035]"
        style={{
          backgroundImage: 'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
          backgroundSize: '48px 48px'
        }}
      />

      {/* Glass vignette */}
      <div className="absolute inset-0 bg-radial from-transparent via-transparent to-[#080c14]/80 pointer-events-none" />
    </div>
  );
};
