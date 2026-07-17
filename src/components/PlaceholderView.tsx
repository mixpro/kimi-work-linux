import React from 'react';
import { KimiLogo } from './Logo';

export function PlaceholderView({ title, text }: { title: string; text: string }) {
  return (
    <div className="placeholder-view">
      <KimiLogo size={56} />
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}
