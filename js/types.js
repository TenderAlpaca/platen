// JSDoc type definitions (no runtime code).

/**
 * @typedef {Object} SoundProfile
 * @property {number} master 0..1
 * @property {{cutoff:number, bodyHz:number, decay:number}} thock
 * @property {{partials:number[], decay:number, knockHz:number, brightness:number}} strike
 * @property {{bodyHz:number}} space
 * @property {{baseHz:number, ratios:number[], decay:number}} bell
 * @property {{ticks:number, slideCutoff:number, stopHz:number}} ret
 * @property {{hz:number, gain:number}} [hum]
 */

/**
 * @typedef {Object} MachineProfile
 * @property {string} id
 * @property {string} name
 * @property {string} era
 * @property {string} blurb
 * @property {'classic'|'top'|'worst'|'modern'|'odd'} group  picker section
 * @property {'typebar'|'element'|'daisy'|'shuttle'} kind  element and daisy travel along a still platen
 * @property {number} pitchCpi  characters per inch (the space width on proportional machines)
 * @property {(10|12)[]} [switchablePitch]
 * @property {{upi:number, space:number, def:number, units:Object<string,string>}} [proportional]  escapement units per character
 * @property {boolean} [capsOnly]  every key prints a capital (Sholes & Glidden)
 * @property {string[]} [faces]  swappable type shuttles (Hammond): index 1 prints italic
 * @property {{family:string, weight:number, sizePt:number, fallbacks:string[], xScale?:number}} font
 * @property {{mode:'full'|'custom', native:string, missing:string[], hints:Object<string,string>}} charset
 * @property {{baselinePt:number, rotationDeg:number, xPt:number, capsBaselineOffsetPt:number}} jitter
 * @property {{baseDensity:number, variance:number, pressureSensitivity:number, unevenMask:'none'|'top'|'bottom'|'left'|'right',
 *   bleedPx:number, ribbonWearRate:number, ribbonFloor:number, film:boolean, colors:('black'|'red')[]}} ink
 * @property {Object<string, {baselinePt?:number, rotationDeg?:number, chips?:{x:number,y:number,r:number}[], fillCounter?:number, faint?:'top'|'bottom'|'left'|'right'}>} defects
 * @property {{hammerRiseMs:number, hammerReturnMs:number, returnMs:number, bellColsBeforeMargin:number, jamWindowMs:number|null,
 *   keyRepeat:string[]|false, fanSlots:number, minGapMs?:number, printMs?:number, lineMemory?:boolean, blindPt?:number,
 *   rush?:{ms:number,xPt:number,yPt:number}, shiftSlip?:number, lineSlip?:number}} mechanics
 * @property {'liftoff'|'fluid'} correction
 * @property {SoundProfile} sound
 * @property {{desk:string, lampWarmth:number}} theme
 */

/**
 * Events. t = ms since document creation; p = pressure 0..1.
 * @typedef {{t:number,k:'strike',ch:string,m:string,ribbon:'black'|'red',p:number,seed:number,d?:1}
 *  | {t:number,k:'space'|'back'|'return'|'tab'|'marginRelease'}
 *  | {t:number,k:'platen',halfLines:number} | {t:number,k:'moveTo',col:number,halfLine:number}
 *  | {t:number,k:'correct',mode:'liftoff'|'fluid'|'fluidWord'}
 *  | {t:number,k:'jam'|'unjam'} | {t:number,k:'machine',m:string}
 *  | {t:number,k:'ribbonNew'} | {t:number,k:'ribbonColor',c:'black'|'red'}
 *  | {t:number,k:'sheetNew',paper:string,size?:string} | {t:number,k:'sheetReinsert',page:number,halfLine:number}
 *  | {t:number,k:'undo'} | {t:number,k:'config',c:Object}
 *  | {t:number,k:'sheetDiscard',page:number,paper:string,size:string,to?:number} | {t:number,k:'sheetRestore',page:number}
 *  | {t:number,k:'shuttle',f:0|1}} Ev
 */

/**
 * @typedef {Object} Doc
 * @property {string} id
 * @property {string} title
 * @property {number} created
 * @property {number} updated
 * @property {1} v
 * @property {number} seed
 * @property {{paperSize:'A4'|'Letter', paper:string, margins:{l:number,r:number,t:number,b:number}, lineSpacing:1|1.5|2,
 *   tabs:number[], carbon:boolean, carbonColor:string, preset:string, overrides:Object}} settings
 * @property {Ev[]} events
 */

export {};
