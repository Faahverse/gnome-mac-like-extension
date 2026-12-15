// A blur effect with rounded corners, written for this extension.
//
// GNOME Shell's own Shell.BlurEffect can only blur a rectangle, so a blurred
// menu with rounded corners shows square blurred corners poking out. This
// effect builds the same kind of blur out of Clutter paint nodes and draws
// the result through a pipeline that cuts the corners round and applies the
// brightness, so the frosted area follows the panel's own shape.
//
// Two modes, like Shell.BlurEffect:
// - 'background' blurs what is already drawn on screen behind the actor
//   (live blur, used for menus, Quick Settings, banners and so on). The actor
//   itself is drawn on top, unchanged.
// - 'actor' replaces the actor's own content with a blurred copy of it. The
//   wallpaper copies behind the top bar and the dock use this ("static blur").

import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Mtk from 'gi://Mtk';
import St from 'gi://St';

// Gaussian blurs get slow when sigma is large, so the picture is shrunk
// first and blurred with a smaller sigma, like Shell.BlurEffect does.
const MAX_SIGMA = 8;
const MIN_DOWNSCALED_SIZE = 64;

// Textures are allocated with some room to spare so a panel that animates
// its size does not need a new texture on every frame.
const TEXTURE_STEP = 64;

const DECLARATIONS = `
uniform vec2 mls_size;
uniform vec2 mls_tex_scale;
uniform vec4 mls_radii;
uniform float mls_brightness;
`;

// Signed distance to a rounded rectangle; negative inside. Each quadrant
// uses its own corner radius (top left, top right, bottom right, bottom left).
const CODE = `
vec2 mls_p = cogl_tex_coord_in[0].xy / mls_tex_scale * mls_size;
vec2 mls_half = mls_size * 0.5;
float mls_r = mls_p.y < mls_half.y
    ? (mls_p.x < mls_half.x ? mls_radii.x : mls_radii.y)
    : (mls_p.x < mls_half.x ? mls_radii.w : mls_radii.z);
mls_r = min(mls_r, min(mls_half.x, mls_half.y));
vec2 mls_q = abs(mls_p - mls_half) - mls_half + vec2(mls_r);
float mls_d = length(max(mls_q, 0.0)) + min(max(mls_q.x, mls_q.y), 0.0) - mls_r;
float mls_alpha = clamp(0.5 - mls_d, 0.0, 1.0);
cogl_color_out.rgb *= mls_brightness;
cogl_color_out *= mls_alpha;
`;

// Mutter 48 renamed cogl_blit_framebuffer() to cogl_framebuffer_blit().
function blit(source, dest, srcX, srcY, dstX, dstY, width, height) {
    if (Cogl.Framebuffer.prototype.blit)
        source.blit(dest, srcX, srcY, dstX, dstY, width, height);
    else
        Cogl.blit_framebuffer(source, dest, srcX, srcY, dstX, dstY, width, height);
}

// Clutter does not say which monitor view is being painted, so remember it
// from the stage's paint signals while the blur is in use.
let paintedView = null;
let viewTrackers = 0;
let viewSignalIds = [];

export function trackPaintedViews() {
    if (viewTrackers++ > 0)
        return;
    viewSignalIds = [
        global.stage.connect('before-paint', (_stage, view) => {
            paintedView = view;
        }),
        global.stage.connect('after-paint', () => {
            paintedView = null;
        }),
    ];
}

export function untrackPaintedViews() {
    if (viewTrackers === 0 || --viewTrackers > 0)
        return;
    for (const id of viewSignalIds)
        global.stage.disconnect(id);
    viewSignalIds = [];
    paintedView = null;
}

function roundUp(value) {
    return Math.max(TEXTURE_STEP, Math.ceil(value / TEXTURE_STEP) * TEXTURE_STEP);
}

// A texture with a framebuffer to draw into and a pipeline to draw it with.
class Target {
    constructor(context, width, height) {
        this.width = roundUp(width);
        this.height = roundUp(height);
        this.texture = Cogl.Texture2D.new_with_size(context, this.width, this.height);
        this.texture.set_components(Cogl.TextureComponents.RGBA);
        this.framebuffer = Cogl.Offscreen.new_with_texture(this.texture);
        this.framebuffer.allocate();
        this.framebuffer.orthographic(0, 0, this.width, this.height, 0, 1);
        this.framebuffer.clear4f(Cogl.BufferBit.COLOR, 0, 0, 0, 0);
        this.pipeline = Cogl.Pipeline.new(context);
        this.pipeline.set_layer_texture(0, this.texture);
        this.pipeline.set_layer_filters(0,
            Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
        this.pipeline.set_layer_wrap_mode(0, Cogl.PipelineWrapMode.CLAMP_TO_EDGE);
        this.context = context;
    }

    fits(context, width, height) {
        return context === this.context && width <= this.width && height <= this.height;
    }
}

export const MacBlurEffect = GObject.registerClass({
    GTypeName: 'MacLikeShellBlurEffect',
}, class MacBlurEffect extends Clutter.Effect {
    /**
     * @param {object} params
     * @param {string} params.mode - 'background' or 'actor'
     * @param {number} params.sigma - blur strength in logical pixels
     * @param {number} params.brightness - 1 keeps the colors, lower darkens
     * @param {number[]|null} params.radii - fixed corner radii, or null to
     *   read them from the actor's CSS border-radius
     * @param {St.Widget|null} params.radiusSource - widget whose CSS corner
     *   radius is used when radii is null (defaults to the actor)
     */
    constructor({mode = 'background', sigma = 30, brightness = 0.6,
        radii = null, radiusSource = null} = {}) {
        super();
        this._mode = mode;
        this._sigma = sigma;
        this._brightness = brightness;
        this._radii = radii;
        this._radiusSource = radiusSource;

        this._box = new Clutter.ActorBox();
        this._color = new Cogl.Color();
        this._capture = null;
        this._output = null;
        this._outputValid = false;
        this._captureRect = null;
        this._redrawQueued = false;
    }

    setParams({sigma, brightness}) {
        if (sigma !== undefined)
            this._sigma = sigma;
        if (brightness !== undefined)
            this._brightness = brightness;
        this._outputValid = false;
        this.get_actor()?.queue_redraw();
    }

    vfunc_set_actor(actor) {
        this._capture = null;
        this._output = null;
        this._outputValid = false;
        super.vfunc_set_actor(actor);
    }

    vfunc_paint_node(node, paintContext, flags) {
        const actor = this.get_actor();
        let blurred = false;
        try {
            if (actor.width >= 1 && actor.height >= 1 && this._sigma > 0) {
                if (this._mode === 'actor')
                    blurred = this._paintActorBlur(node, paintContext, flags, actor);
                else
                    this._paintBackgroundBlur(node, paintContext, actor);
            }
        } catch (e) {
            // Never leave the actor unpainted because of a blur problem.
            if (!this._warned)
                console.warn(`[Mac-Like Shell] blur skipped: ${e.message}`);
            this._warned = true;
        }

        // In 'actor' mode the blurred copy replaces the content; otherwise
        // the actor is drawn on top of its blurred background.
        if (this._mode !== 'actor' || !blurred)
            node.add_child(new Clutter.ActorNode(actor, -1));
    }

    // --- shared pieces -------------------------------------------------------

    _viewScale() {
        return paintedView?.get_scale() ?? 1;
    }

    _themeScale(actor) {
        return St.ThemeContext.get_for_stage(actor.get_stage()).scale_factor;
    }

    _cornerRadii(actor) {
        if (this._radii)
            return this._radii.map(r => r * this._themeScale(actor));

        const source = this._radiusSource ?? actor;
        if (!(source instanceof St.Widget))
            return [0, 0, 0, 0];
        const node = source.get_theme_node();
        return [St.Corner.TOPLEFT, St.Corner.TOPRIGHT,
            St.Corner.BOTTOMRIGHT, St.Corner.BOTTOMLEFT]
            .map(corner => node.get_border_radius(corner));
    }

    _ensureOutput(context, width, height) {
        if (this._output?.fits(context, width, height))
            return;
        this._output = new Target(context, width, height);
        const snippet = Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, DECLARATIONS, CODE);
        this._output.pipeline.add_snippet(snippet);
        this._outputValid = false;
    }

    _setUniforms(actor, usedWidth, usedHeight) {
        const pipeline = this._output.pipeline;
        const set = (name, count, values) => {
            const location = pipeline.get_uniform_location(name);
            if (location >= 0)
                pipeline.set_uniform_float(location, count, 1, values);
        };
        set('mls_size', 2, [actor.width, actor.height]);
        set('mls_tex_scale', 2,
            [usedWidth / this._output.width, usedHeight / this._output.height]);
        set('mls_radii', 4, this._cornerRadii(actor));
        set('mls_brightness', 1, [this._brightness]);

        const opacity = actor.get_paint_opacity() / 255;
        this._color.init_from_4f(opacity, opacity, opacity, opacity);
        pipeline.set_color(this._color);
    }

    _downscale(sigma, width, height) {
        let factor = 1;
        while (sigma / factor > MAX_SIGMA &&
               width / (factor * 2) >= MIN_DOWNSCALED_SIZE &&
               height / (factor * 2) >= MIN_DOWNSCALED_SIZE)
            factor *= 2;
        return factor;
    }

    // Blur `sourceNode`'s picture (drawn at small size) into the output
    // target, then draw the output over the actor's area through the
    // rounded-corner pipeline.
    _addBlurNodes(node, actor, smallWidth, smallHeight, sigma, sourceNode) {
        const blurNode = Clutter.BlurNode.new(smallWidth, smallHeight, sigma);
        this._box.init(0, 0, smallWidth, smallHeight);
        blurNode.add_rectangle(this._box);
        blurNode.add_child(sourceNode);

        const outputLayer = Clutter.LayerNode.new_to_framebuffer(
            this._output.framebuffer, this._output.pipeline);
        outputLayer.add_child(blurNode);
        this._addOutputRectangle(outputLayer, actor, smallWidth, smallHeight);
        node.add_child(outputLayer);
    }

    _addOutputRectangle(outputNode, actor, usedWidth, usedHeight) {
        this._box.init(0, 0, actor.width, actor.height);
        outputNode.add_texture_rectangle(this._box, 0, 0,
            usedWidth / this._output.width, usedHeight / this._output.height);
    }

    // --- 'actor' mode: blur the actor's own content --------------------------

    _paintActorBlur(node, paintContext, flags, actor) {
        const context = paintContext.get_framebuffer().get_context();
        const scale = this._viewScale();
        const width = actor.width * scale;
        const height = actor.height * scale;
        const sigma = this._sigma * this._themeScale(actor) * scale;
        const factor = this._downscale(sigma, width, height);
        const smallWidth = Math.max(1, Math.ceil(width / factor));
        const smallHeight = Math.max(1, Math.ceil(height / factor));

        this._ensureOutput(context, smallWidth, smallHeight);
        this._setUniforms(actor, smallWidth, smallHeight);

        const dirty = flags & Clutter.EffectPaintFlags.ACTOR_DIRTY;
        if (this._outputValid && !dirty &&
            this._usedWidth === smallWidth && this._usedHeight === smallHeight) {
            // Nothing changed since the last paint: draw the cached blur.
            const cached = new Clutter.PipelineNode(this._output.pipeline);
            this._addOutputRectangle(cached, actor, smallWidth, smallHeight);
            node.add_child(cached);
            return true;
        }

        if (!this._capture?.fits(context, smallWidth, smallHeight))
            this._capture = new Target(context, smallWidth, smallHeight);
        const capture = this._capture;
        // Draw the actor, in its own coordinates, into the small texture.
        capture.framebuffer.orthographic(0, 0,
            actor.width * capture.width / smallWidth,
            actor.height * capture.height / smallHeight, 0, 1);

        const captureLayer = Clutter.LayerNode.new_to_framebuffer(
            capture.framebuffer, capture.pipeline);
        captureLayer.add_child(new Clutter.ActorNode(actor, 255));
        this._box.init(0, 0, smallWidth, smallHeight);
        captureLayer.add_texture_rectangle(this._box, 0, 0,
            smallWidth / capture.width, smallHeight / capture.height);

        this._addBlurNodes(node, actor, smallWidth, smallHeight,
            sigma / factor, captureLayer);
        this._usedWidth = smallWidth;
        this._usedHeight = smallHeight;
        this._outputValid = true;
        return true;
    }

    // --- 'background' mode: blur what is on screen behind the actor ----------

    // Where the actor is in the framebuffer being painted, in pixels.
    _framebufferRect(framebuffer, actor) {
        const m = framebuffer.get_modelview_matrix()
            .multiply(framebuffer.get_projection_matrix())
            .to_float();
        const vx = framebuffer.get_viewport_x();
        const vy = framebuffer.get_viewport_y();
        const vw = framebuffer.get_viewport_width();
        const vh = framebuffer.get_viewport_height();

        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const [x, y] of [[0, 0], [actor.width, 0],
            [0, actor.height], [actor.width, actor.height]]) {
            const w = x * m[3] + y * m[7] + m[15];
            const px = vx + ((x * m[0] + y * m[4] + m[12]) / w + 1) * vw / 2;
            const py = vy + (1 - (x * m[1] + y * m[5] + m[13]) / w) * vh / 2;
            x1 = Math.min(x1, px);
            y1 = Math.min(y1, py);
            x2 = Math.max(x2, px);
            y2 = Math.max(y2, py);
        }
        if (![x1, y1, x2, y2].every(Number.isFinite))
            return null;

        x1 = Math.floor(x1 + 0.01);
        y1 = Math.floor(y1 + 0.01);
        return {
            x: x1,
            y: y1,
            width: Math.max(1, Math.ceil(x2 - 0.01) - x1),
            height: Math.max(1, Math.ceil(y2 - 0.01) - y1),
        };
    }

    // The parts of `rect` that were redrawn in this frame. Everything else
    // in the framebuffer still holds the last frame, including this blur, so
    // only these parts are copied fresh; the rest of the copy is kept.
    _damagedParts(paintContext, rect, full) {
        const clip = paintContext.get_redraw_clip();
        const view = paintedView;
        if (full || !clip || !view)
            return [rect];

        const layout = view.layout;
        if (!layout)
            return [rect];
        const scale = view.get_scale();
        const parts = [];
        const iter = new Mtk.RegionIterator();
        for (iter.init(clip); !iter.at_end(); iter.next()) {
            const r = iter.rectangle;
            const x1 = Math.max(rect.x, Math.ceil((r.x - layout.x) * scale));
            const y1 = Math.max(rect.y, Math.ceil((r.y - layout.y) * scale));
            const x2 = Math.min(rect.x + rect.width,
                Math.floor((r.x + r.width - layout.x) * scale));
            const y2 = Math.min(rect.y + rect.height,
                Math.floor((r.y + r.height - layout.y) * scale));
            if (x2 > x1 && y2 > y1)
                parts.push({x: x1, y: y1, width: x2 - x1, height: y2 - y1});
        }
        return parts;
    }

    _covers(parts, rect) {
        const region = Mtk.Region.create_rectangle(new Mtk.Rectangle(rect));
        for (const part of parts)
            region.subtract_rectangle(new Mtk.Rectangle(part));
        return region.is_empty();
    }

    _paintBackgroundBlur(node, paintContext, actor) {
        const framebuffer = paintContext.get_framebuffer();
        const context = framebuffer.get_context();
        const rect = this._framebufferRect(framebuffer, actor);
        if (!rect)
            return;

        // Keep the copy inside the framebuffer.
        const srcX = Math.max(0, rect.x);
        const srcY = Math.max(0, rect.y);
        const copyWidth = Math.min(rect.x + rect.width, framebuffer.get_width()) - srcX;
        const copyHeight = Math.min(rect.y + rect.height, framebuffer.get_height()) - srcY;
        if (copyWidth <= 0 || copyHeight <= 0)
            return;

        const moved = !this._captureRect ||
            this._captureRect.x !== rect.x || this._captureRect.y !== rect.y ||
            this._captureRect.width !== rect.width ||
            this._captureRect.height !== rect.height ||
            this._captureFramebuffer !== framebuffer;
        if (!this._capture?.fits(context, rect.width, rect.height))
            this._capture = new Target(context, rect.width, rect.height);
        this._captureRect = rect;
        this._captureFramebuffer = framebuffer;

        const visible = {x: srcX, y: srcY, width: copyWidth, height: copyHeight};
        const parts = this._damagedParts(paintContext, visible, moved);
        for (const part of parts) {
            blit(framebuffer, this._capture.framebuffer, part.x, part.y,
                part.x - rect.x, part.y - rect.y, part.width, part.height);
        }

        // The blur spreads past what was redrawn, so when only part of it was
        // redrawn, redraw all of it next frame with a fresh copy.
        if (!moved && !this._redrawQueued && !this._covers(parts, visible)) {
            this._redrawQueued = true;
            actor.queue_redraw();
        } else {
            this._redrawQueued = false;
        }

        const scale = this._viewScale();
        const sigma = this._sigma * this._themeScale(actor) * scale;
        const factor = this._downscale(sigma, rect.width, rect.height);
        const smallWidth = Math.max(1, Math.ceil(rect.width / factor));
        const smallHeight = Math.max(1, Math.ceil(rect.height / factor));
        this._ensureOutput(context, smallWidth, smallHeight);
        this._setUniforms(actor, smallWidth, smallHeight);

        // Draw the copy shrunk into the blur's input.
        const source = new Clutter.PipelineNode(this._capture.pipeline);
        this._box.init(0, 0, smallWidth, smallHeight);
        source.add_texture_rectangle(this._box, 0, 0,
            rect.width / this._capture.width, rect.height / this._capture.height);

        this._addBlurNodes(node, actor, smallWidth, smallHeight,
            sigma / factor, source);
    }
});
