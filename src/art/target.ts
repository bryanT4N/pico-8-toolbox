// On the sprite sheet x and y count columns and rows of sprites, 0–15; on the map they count cells.
export type Rect = { x: number; y: number; w: number; h: number };

// What the operations of the Sprites and Map tabs act on: a rectangle of sprites or of map cells.
export type ArtTarget = { tab: 'sprites'; rect: Rect } | { tab: 'map'; rect: Rect };
