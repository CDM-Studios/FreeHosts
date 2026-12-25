import { Cpu, HardDrive, MemoryStick } from 'lucide-react';

// "1.5 GB" -> 1536, "200 MB" -> 200. Anything unreadable -> 0, which sorts last.
export function toMB(text) {
  const m = /([\d.]+)\s*(t|g|m)i?[bo]?/i.exec(text || '');
  if (!m) return 0;
  const n = parseFloat(m[1]);
  return n * { t: 1024 * 1024, g: 1024, m: 1 }[m[2].toLowerCase()];
}

// The free tier's RAM, storage and CPU, as a compact line. Renders nothing if none are known.
export default function FreeSpecs({ host, className = '' }) {
  const specs = [
    { icon: MemoryStick, value: host.freeRam, label: 'RAM' },
    { icon: HardDrive, value: host.freeStorage, label: 'storage' },
    { icon: Cpu, value: host.freeCpu, label: 'CPU' },
  ].filter((s) => s.value);
  if (!specs.length) return null;
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-400 ${className}`}>
      <span className="text-stone-500">Free:</span>
      {specs.map(({ icon: Icon, value, label }) => (
        <span key={label} className="inline-flex items-center gap-1" title={`Free tier ${label}`}>
          <Icon className="h-3.5 w-3.5 text-stone-500" />
          {value} <span className="text-stone-500">{label}</span>
        </span>
      ))}
    </div>
  );
}
