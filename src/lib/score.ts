import type { Product } from '../types';
// Prototype-only transparent heuristic. Not an FSSAI rating or medical assessment.
export function calculateScore(n: Product['nutrition']): number | null {
 const values=[n.energy,n.sugar,n.satFat,n.sodium,n.fibre,n.protein];
 // Missing fields must not silently become zero or improve the score.
 if(values.some(v=>v===null||!Number.isFinite(v))) return null;
 let score=100;
 score -= Math.min(24, Math.max(0,(n.sugar as number)-5)*1.25);
 score -= Math.min(22, Math.max(0,(n.sodium as number)-120)*0.035);
 score -= Math.min(18, Math.max(0,(n.satFat as number)-2)*2.0);
 score += Math.min(12,(n.fibre as number)*0.65);
 score += Math.min(8,(n.protein as number)*0.25);
 return Math.max(0,Math.min(100,Math.round(score)));
}
export function scoreLabel(score:number|null){if(score===null)return 'Not enough nutrition data';return score>=75?'Everyday choice':score>=50?'Check the details':'Enjoy mindfully';}
