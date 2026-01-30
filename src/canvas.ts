import debounce from 'lodash-es/debounce';
import settings from './settings';
import loadFont from './utils/loadFont';
import blacklist from './utils/blacklist.json';

// Destructure mostly for type inference or default values reference, 
// but we will use settings object directly in draw to allow scaling.
// const { ... } = settings; 

export default class LogoCanvas {
  public canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public textL = 'Blue';
  public textR = 'Archive';

  // These metrics need to be calculated per-draw or stored? 
  // If we have separate preview/export, we shouldn't share state that affects layout unless we re-measure.
  private textMetricsL: TextMetrics | null = null;
  private textMetricsR: TextMetrics | null = null;

  private canvasWidthL = settings.canvasWidth / 2;
  private canvasWidthR = settings.canvasWidth / 2;
  private textWidthL = 0;
  private textWidthR = 0;
  private graphOffset = { ...settings.graphOffset };
  private remarkOffset = { X: 0, Y: 0 };
  private textRemark = '';
  private remarkFontSize = 42;
  private colorL = '#128AFA';
  private colorR = '#2B2B2B';
  private colorHalo = '#128AFA';
  private colorRemark = '#2B2B2B';
  private transparentBg = false;

  // Cache for unsupported chars
  private unsupportedChars = new Set(blacklist);

  constructor() {
    this.canvas = document.querySelector('#canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.canvas.height = settings.canvasHeight;
    this.canvas.width = settings.canvasWidth;
    this.bindEvent();
  }

  isCharSupported(char: string): boolean {
    return !this.unsupportedChars.has(char);
  }

  getFontForText(text: string, fontSize: number): string {
    const fontMain = `${fontSize}px RoGSanSrfStd-Bd`;
    const fontFallback = `${fontSize * 0.96}px GlowSansTC-Normal-Heavy`;

    for (const char of text) {
      if (!this.isCharSupported(char)) {
        return fontFallback;
      }
    }
    return fontMain;
  }

  tintImage(image: HTMLImageElement, color: string): HTMLCanvasElement | HTMLImageElement {
    const buffer = document.createElement('canvas');
    buffer.width = image.width;
    buffer.height = image.height;
    const bx = buffer.getContext('2d');
    if (!bx) return image;

    bx.fillStyle = color;
    bx.fillRect(0, 0, buffer.width, buffer.height);
    bx.globalCompositeOperation = 'destination-atop';
    bx.drawImage(image, 0, 0);
    return buffer;
  }

  /**
   * Main drawing method.
   * @param targetCtx Context to draw to. Defaults to this.ctx (preview).
   * @param scale Scaling factor. Defaults to 1.
   * @param fitToContent Whether to crop width to content. Defaults to false.
   */
  async draw(targetCtx?: CanvasRenderingContext2D, scale: number = 1, fitToContent: boolean = false) {
    const c = targetCtx || this.ctx;

    // Calculate scaled settings
    const s = {
      canvasHeight: settings.canvasHeight * scale,
      canvasWidth: settings.canvasWidth * scale,
      fontSize: settings.fontSize * scale,
      horizontalTilt: settings.horizontalTilt, // ratio
      textBaseLine: settings.textBaseLine, // ratio
      paddingX: settings.paddingX * scale,
      graphOffset: {
        X: this.graphOffset.X * scale, // Use this.graphOffset to respect UI sliders
        Y: this.graphOffset.Y * scale
      },
      remarkOffset: {
        X: this.remarkOffset.X * scale,
        Y: this.remarkOffset.Y * scale
      },
      remarkFontSize: this.remarkFontSize * scale,
      hollowPath: settings.hollowPath // Normalized coords, no scaling needed here if logic uses canvasHeight
    };

    // If drawing to main canvas, show loading (skip for export?)
    const isPreview = c === this.ctx;
    if (isPreview) {
      document.querySelector('#loading')!.classList.remove('hidden');
    }

    // Load font (only needs text content, sizing handled by browser)
    await loadFont(this.textL + this.textR);

    if (isPreview) {
      document.querySelector('#loading')!.classList.add('hidden');
    }

    // Determine fonts for each side
    const fontL = this.getFontForText(this.textL, s.fontSize);
    const fontR = this.getFontForText(this.textR, s.fontSize);

    const fontRemark = this.getFontForText(this.textRemark, s.remarkFontSize);

    // Measure Text
    c.font = fontL;
    const measurementsL = c.measureText(this.textL);
    c.font = fontR;
    const measurementsR = c.measureText(this.textR);

    // Calculate Layout Widths
    // Formula: width - (baseline * height + descent) * tilt
    // Descent and Ascent need to be from fontBoundingBox if available, else standard
    // We cast to any because standard TS definition might miss fontBoundingBox properties in some envs
    const measL = measurementsL as any;
    const measR = measurementsR as any;

    const textWidthL = measL.width -
      (s.textBaseLine * s.canvasHeight + measL.fontBoundingBoxDescent) * s.horizontalTilt;

    const textWidthR = measR.width +
      (s.textBaseLine * s.canvasHeight - measR.fontBoundingBoxAscent) * s.horizontalTilt;

    // Canvas Widths (Half-widths)
    let canvasWidthL = 0;
    let canvasWidthR = 0;

    if (fitToContent) {
      canvasWidthL = textWidthL + s.paddingX;
      canvasWidthR = textWidthR + s.paddingX;
    } else {
      canvasWidthL = s.canvasWidth / 2;
      canvasWidthR = s.canvasWidth / 2;

      if (textWidthL + s.paddingX > s.canvasWidth / 2) {
        canvasWidthL = textWidthL + s.paddingX;
      }
      if (textWidthR + s.paddingX > s.canvasWidth / 2) {
        canvasWidthR = textWidthR + s.paddingX;
      }
    }

    // Resize target canvas
    c.canvas.width = canvasWidthL + canvasWidthR;
    c.canvas.height = s.canvasHeight;

    // Clear
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);

    // Background
    if (!this.transparentBg) {
      c.fillStyle = '#fff';
      c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    }

    // --- DRAWING ---

    // REMARK
    // Draw remark first so it's behind if there's overlap? Or last? Text typically on top.
    // Let's draw it last, but we calculate position here.
    // Actually, "Remark" usually goes below or to the side.
    // Let's define default position: Bottom Right of the logo.

    // BLUE TEXT
    c.font = fontL;
    c.fillStyle = this.colorL;
    c.textAlign = 'end';
    c.setTransform(1, 0, s.horizontalTilt, 1, 0, 0);
    c.fillText(this.textL, canvasWidthL, s.canvasHeight * s.textBaseLine);
    c.resetTransform();

    // HALO
    // Coords: center - height/2 + offset
    c.drawImage(
      this.tintImage(window.halo, this.colorHalo),
      canvasWidthL - s.canvasHeight / 2 + s.graphOffset.X,
      s.graphOffset.Y,
      s.canvasHeight,
      s.canvasHeight
    );

    // BLACK TEXT
    c.font = fontR;
    c.fillStyle = this.colorR;
    c.textAlign = 'start';

    if (this.transparentBg) {
      c.globalCompositeOperation = 'destination-out';
    }

    c.strokeStyle = 'white';
    c.lineWidth = 12 * scale; // Scale stroke width!
    c.setTransform(1, 0, s.horizontalTilt, 1, 0, 0);

    // Stroke Loop
    let currentX = canvasWidthL;
    for (const char of this.textR) {
      c.font = fontR;

      const originalTextAlign = c.textAlign;
      c.textAlign = 'start';
      c.strokeText(char, currentX, s.canvasHeight * s.textBaseLine);
      currentX += c.measureText(char).width;
      c.textAlign = originalTextAlign;
    }

    c.globalCompositeOperation = 'source-over';

    // Fill Loop 
    currentX = canvasWidthL;
    for (const char of this.textR) {
      c.font = fontR;
      const originalTextAlign = c.textAlign;
      c.textAlign = 'start';
      c.fillText(char, currentX, s.canvasHeight * s.textBaseLine);
      currentX += c.measureText(char).width;
      c.textAlign = originalTextAlign;
    }

    c.resetTransform();

    // CROSS
    const graph = {
      X: canvasWidthL - s.canvasHeight / 2 + s.graphOffset.X,
      Y: s.graphOffset.Y,
    };
    c.beginPath();
    // Hollow path coords are normalized to 500 height.
    // Factor = canvasHeight / 500.
    const hScale = s.canvasHeight / 500;

    c.moveTo(
      graph.X + s.hollowPath[0][0] * hScale,
      graph.Y + s.hollowPath[0][1] * hScale
    );
    for (let i = 1; i < 4; i++) {
      c.lineTo(
        graph.X + s.hollowPath[i][0] * hScale,
        graph.Y + s.hollowPath[i][1] * hScale
      );
    }
    c.closePath();

    if (this.transparentBg) {
      c.globalCompositeOperation = 'destination-out';
    }
    c.fillStyle = 'white';
    c.fill();
    c.globalCompositeOperation = 'source-over';
    c.drawImage(
      window.cross,
      canvasWidthL - s.canvasHeight / 2 + s.graphOffset.X,
      s.graphOffset.Y,
      s.canvasHeight,
      s.canvasHeight
    );

    // REMARK DRAWING
    if (this.textRemark) {
      c.font = fontRemark;
      c.fillStyle = this.colorRemark;
      c.textAlign = 'end'; // Align to right side of the canvas/text
      const remarkX = canvasWidthL + (textWidthR) + s.remarkOffset.X;
      // Approximate Y position: below text. 
      // Baseline is s.canvasHeight * s.textBaseLine.
      // Let's put it slightly below baseline.
      const remarkY = s.canvasHeight * s.textBaseLine + s.remarkFontSize + s.remarkOffset.Y;

      c.setTransform(1, 0, s.horizontalTilt, 1, 0, 0);
      c.fillText(this.textRemark, remarkX, remarkY);
      c.resetTransform();
    }
  }

  bindEvent() {
    const process = (id: 'textL' | 'textR', el: HTMLInputElement) => {
      this[id] = el.value;
      this.draw();
    };
    for (const t of ['textL', 'textR']) {
      const id = t as 'textL' | 'textR';
      const el = document.getElementById(id)! as HTMLInputElement;
      el.addEventListener('compositionstart', () => el.setAttribute('composing', ''));
      el.addEventListener('compositionend', () => {
        process(id, el);
        el.removeAttribute('composing');
      });
      el.addEventListener(
        'input',
        debounce(() => {
          if (el.hasAttribute('composing')) {
            return;
          }
          process(id, el);
        }, 300)
      );
    }
    document.querySelector('#save')!.addEventListener('click', () => this.saveImg());
    document.querySelector('#copy')!.addEventListener('click', () => this.copyImg());
    const tSwitch = document.querySelector('#transparent')! as HTMLInputElement;
    tSwitch.addEventListener('change', () => {
      this.transparentBg = tSwitch.checked;
      this.draw();
    });
    const gx = document.querySelector('#graphX')! as HTMLInputElement;
    const gy = document.querySelector('#graphY')! as HTMLInputElement;
    gx.addEventListener('input', () => {
      this.graphOffset.X = parseInt(gx.value);
      this.draw();
    });
    gy.addEventListener('input', () => {
      this.graphOffset.Y = parseInt(gy.value);
      this.draw();
    });

    const textRemark = document.getElementById('textRemark') as HTMLInputElement;
    const processRemark = () => {
      this.textRemark = textRemark.value;
      this.draw();
    };
    textRemark.addEventListener('compositionstart', () => textRemark.setAttribute('composing', ''));
    textRemark.addEventListener('compositionend', () => {
      processRemark();
      textRemark.removeAttribute('composing');
    });
    textRemark.addEventListener('input', debounce(() => {
      if (textRemark.hasAttribute('composing')) return;
      processRemark();
    }, 300));

    const remarkSize = document.getElementById('remarkSize') as HTMLInputElement;
    remarkSize.addEventListener('input', () => {
      this.remarkFontSize = parseInt(remarkSize.value) || 42;
      this.draw();
    });

    const remarkX = document.getElementById('remarkX') as HTMLInputElement;
    remarkX.addEventListener('input', () => {
      this.remarkOffset.X = parseInt(remarkX.value) || 0;
      this.draw();
    });

    const remarkY = document.getElementById('remarkY') as HTMLInputElement;
    remarkY.addEventListener('input', () => {
      this.remarkOffset.Y = parseInt(remarkY.value) || 0;
      this.draw();
    });

    // Colors
    const bindColor = (id: string, prop: 'colorL' | 'colorR' | 'colorHalo' | 'colorRemark') => {
      const el = document.getElementById(id) as HTMLInputElement;
      el.addEventListener('input', () => {
        this[prop] = el.value;
        this.draw();
      });
    };

    bindColor('colorL', 'colorL');
    bindColor('colorR', 'colorR');
    bindColor('colorHalo', 'colorHalo');
    bindColor('colorRemark', 'colorRemark');
  }

  async generateImg(): Promise<Blob> {
    const outputCanvas = document.createElement('canvas');
    // Scale factor for 4K: 2160 / 250 = 8.64
    const scale = 8.64;

    // Call draw with fitToContent = true
    await this.draw(outputCanvas.getContext('2d')!, scale, true);

    return new Promise<Blob>((resolve, reject) => {
      outputCanvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject();
        }
      });
    });
  }

  saveImg() {
    this.generateImg().then((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      if (this.textRemark) {
        a.download = `${this.textL}${this.textR}_${this.textRemark}.png`;
      } else {
        a.download = `${this.textL}${this.textR}.png`;
      }
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  async copyImg() {
    const blob = await this.generateImg();
    const cp = [new ClipboardItem({ 'image/png': blob })];
    navigator.clipboard
      .write(cp)
      .then(() => {
        console.log('image copied');
        const msg = document.querySelector('#message-switch') as HTMLInputElement;
        msg.checked = true;
        setTimeout(() => (msg.checked = false), 2000);
      })
      .catch((e) => console.error("can't copy", e));
  }
}
