// Messages between the TV, the server, and the phone (controller).
// The server only knows host/join/peer; everything else is relayed 1:1 between TV and phone.

export type CalibStep = 'idle' | 'level' | 'tilt' | 'done' | 'failed';
export type GamePhase = 'lobby' | 'calibrating' | 'ready' | 'countdown' | 'playing' | 'over';

/** TV -> server */
export interface HostMsg { t: 'host'; code?: string }
/** Phone -> server */
export interface JoinMsg { t: 'join'; code: string }

/** Server -> TV */
export interface HostedMsg { t: 'hosted'; code: string; controllerUrl: string }
/** Server -> phone */
export interface JoinedMsg { t: 'joined'; code: string }
/** Server -> TV/phone: the other side connected or left */
export interface PeerMsg { t: 'peer'; connected: boolean }
export interface ErrorMsg { t: 'error'; message: string }

/** Phone -> TV: steering values, ~60 Hz. s = steer -1..1 (right +), p = pitch -1..1, a = raw angle in degrees */
export interface InputMsg { t: 'input'; s: number; p: number; a: number }
/** Phone -> TV: calibration progress */
export interface CalibMsg { t: 'calib'; step: CalibStep; progress: number; hint?: string; count?: number }
/** Phone -> TV: button on the phone */
export interface ActionMsg { t: 'action'; a: 'calibrate' | 'start' | 'pause' }
/** Phone -> TV: parent settings (round length in seconds, music, sound effects) */
export interface SettingsMsg { t: 'settings'; roundTime: number; music: boolean; sfx: boolean }

/** TV -> phone: game state for the phone display */
export interface GameMsg { t: 'game'; phase: GamePhase; score: number; paused?: boolean }
/** TV -> phone: start calibration (e.g. OK on the remote control) */
export interface CmdMsg { t: 'cmd'; c: 'calibrate' }

export type RelayMsg = InputMsg | CalibMsg | ActionMsg | SettingsMsg | GameMsg | CmdMsg;
export type ServerMsg = HostedMsg | JoinedMsg | PeerMsg | ErrorMsg;
export type AnyMsg = HostMsg | JoinMsg | ServerMsg | RelayMsg;

export const WS_PATH = '/ws';
export const HTTP_PORT = 8080;
export const HTTPS_PORT = 8443;
