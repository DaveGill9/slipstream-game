// Draws pixel art sharp at any scale or angle (the "fat pixel" shader).
//
// The game is drawn at the screen's full resolution, with each art pixel
// covering a few screen pixels. Plain nearest-neighbour sampling makes
// those blocks uneven (some 2 px wide, some 3) and, once the kart-up camera
// turns, steps every straight edge. This shader keeps each art pixel a
// flat square and blends only across its edge, over exactly one screen
// pixel, so edges stay straight and steady while the view rotates or
// glides. It needs linear texture filtering (pixelArt off in the game
// config) and each texture's size, which onBind sets per object.
import Phaser from "phaser";

const fragShader = `
#extension GL_OES_standard_derivatives : enable
#define SHADER_NAME SMOOTH_PIXELS_FS
precision highp float;
uniform sampler2D uMainSampler;
uniform vec2 uTexSize;
varying vec2 outTexCoord;
varying float outTintEffect;
varying vec4 outTint;
void main ()
{
    // Position in texels; move to the nearest texel edge only within one
    // screen pixel of it, so linear filtering blends just that edge.
    vec2 texel = outTexCoord * uTexSize;
    vec2 edge = floor(texel + 0.5);
    vec2 perPixel = max(fwidth(texel), vec2(1e-4));
    texel = edge + clamp((texel - edge) / perPixel, -0.5, 0.5);
    vec4 texture = texture2D(uMainSampler, texel / uTexSize);
    vec4 tint = vec4(outTint.bgr * outTint.a, outTint.a);
    vec4 color = texture * tint;
    if (outTintEffect == 1.0)
    {
        color.rgb = mix(texture.rgb, outTint.bgr * outTint.a, texture.a);
    }
    else if (outTintEffect == 2.0)
    {
        color = tint;
    }
    gl_FragColor = color;
}
`;

export class SmoothPixels
  extends Phaser.Renderer.WebGL.Pipelines.SinglePipeline
{
  private size = { w: 0, h: 0 };
  constructor(game: Phaser.Game) {
    // fwidth() needs this extension in WebGL 1; nearly every GPU has it.
    (game.renderer as Phaser.Renderer.WebGL.WebGLRenderer).gl.getExtension(
      "OES_standard_derivatives",
    );
    super({ game, fragShader });
  }
  onBind(gameObject?: Phaser.GameObjects.GameObject) {
    const source = (gameObject as Phaser.GameObjects.Image | undefined)?.frame
      ?.source;
    if (!source) return;
    if (source.width === this.size.w && source.height === this.size.h) return;
    // Draw what is queued with the old size before switching.
    this.flush();
    this.size = { w: source.width, h: source.height };
    this.set2f("uTexSize", source.width, source.height);
  }
}
/** Whether the game is drawing with WebGL (and so with SmoothPixels). */
export const smooth = (game: Phaser.Game) =>
  game.renderer.type === Phaser.WEBGL;
