import { useEffect, useState } from "react";
import { ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import countries from "./data/worldCountries.json";

export function VisitorWorldMap({ counts, selected, onSelect, disabled = false }) {
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState([500,250]);
  const [hovered, setHovered] = useState(null);
  const [focused, setFocused] = useState(0);
  const max = Math.max(1,...countries.map((country)=>counts[country.code]||0));
  function shade(count) { return count ? `rgba(0,103,184,${.25+.65*Math.log1p(count)/Math.log1p(max)})` : '#e5ebf2'; }
  useEffect(() => {
    const country = countries.find((item) => item.code === selected);
    if (country) setCenter(country.center);
    else { setZoom(1); setCenter([500,250]); }
  }, [selected]);
  function select(country) {
    if (disabled) return;
    onSelect(country.code);
    setCenter(country.center);
  }
  const width = 1000/zoom, height = 500/zoom;
  const left = Math.max(0,Math.min(1000-width,center[0]-width/2));
  const top = Math.max(0,Math.min(500-height,center[1]-height/2));
  return (
    <div className={`visitor-world-map ${disabled ? 'is-loading' : ''}`}>
      <div className="visitor-map-tools" aria-label="Map controls">
        <button type="button" aria-label="Zoom in" onClick={()=>setZoom((z)=>Math.min(4,z+1))} disabled={zoom===4}><ZoomIn size={17}/></button>
        <button type="button" aria-label="Zoom out" onClick={()=>setZoom((z)=>Math.max(1,z-1))} disabled={zoom===1}><ZoomOut size={17}/></button>
        <button type="button" aria-label="Reset map view" onClick={()=>{setZoom(1);setCenter([500,250]);}}><RotateCcw size={16}/></button>
      </div>
      <svg viewBox={`${left} ${top} ${width} ${height}`} aria-label="World map. Select a country for page-view details." role="group" preserveAspectRatio="xMidYMid meet">
        <rect x="0" y="0" width="1000" height="500" fill="#f7fafc" />
        {countries.map((country,index) => <path key={`${country.code}-${index}`} d={country.path} fill={selected===country.code ? '#004578' : shade(counts[country.code]||0)} fillRule="evenodd" stroke={selected===country.code ? '#061b33' : '#ffffff'} strokeWidth={selected===country.code ? 1.8 : .6} vectorEffect="non-scaling-stroke" role="button" data-map-index={index} tabIndex={disabled || index !== focused ? -1 : 0} aria-disabled={disabled} aria-pressed={selected===country.code} aria-label={`${country.name}: ${counts[country.code]||0} page views. Select country.`} onClick={(event)=>select(country,event)} onKeyDown={(event)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();select(country,event);} else if(['ArrowRight','ArrowLeft','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?countries.length-1:(index+(event.key==='ArrowRight'?1:-1)+countries.length)%countries.length;setFocused(next);event.currentTarget.ownerSVGElement.querySelector(`[data-map-index="${next}"]`)?.focus();}}} onMouseEnter={()=>setHovered(country)} onMouseLeave={()=>setHovered(null)} onFocus={()=>{setFocused(index);setHovered(country);if(zoom>1)setCenter(country.center);}} onBlur={()=>setHovered(null)}><title>{country.name}: {(counts[country.code]||0).toLocaleString('en-IN')} page views</title></path>)}
      </svg>
      <div className="visitor-map-legend"><span><i />No visits</span><span className="visitor-map-scale" /><span>More visits</span><strong aria-live="polite">{hovered ? `${hovered.name} · ${(counts[hovered.code]||0).toLocaleString('en-IN')} views` : 'Click a country to explore'}</strong></div>
    </div>
  );
}
