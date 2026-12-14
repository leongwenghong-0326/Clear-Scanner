/**
 * ClearScan Studio — Client-Side Document Image Processing Engine
 * Implements automatic document corner detection, 4-point homography perspective warp,
 * lossless 90-degree rotation, and 6 scanner enhancement filters (including integral-image
 * adaptive background whitening for the "Clear" filter).
 */
const ImageEngine = (() => {
    'use strict';

    function loadImage(src) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Failed to load image resource.'));
            img.src = src;
        });
    }

    function imageToCanvas(img, maxDim = 1800) {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (maxDim && Math.max(w, h) > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, w, h);
        return canvas;
    }

    function rotateCanvas(srcCanvas, deltaDeg) {
        const norm = ((deltaDeg % 360) + 360) % 360;
        if (norm === 0) {
            const copy = document.createElement('canvas');
            copy.width = srcCanvas.width;
            copy.height = srcCanvas.height;
            copy.getContext('2d').drawImage(srcCanvas, 0, 0);
            return copy;
        }
        const out = document.createElement('canvas');
        const swap = norm === 90 || norm === 270;
        out.width = swap ? srcCanvas.height : srcCanvas.width;
        out.height = swap ? srcCanvas.width : srcCanvas.height;
        const ctx = out.getContext('2d');
        ctx.translate(out.width / 2, out.height / 2);
        ctx.rotate((norm * Math.PI) / 180);
        ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
        return out;
    }

    async function rotateDataUrl(dataUrl, deltaDeg) {
        const img = await loadImage(dataUrl);
        const base = imageToCanvas(img, 2000);
        const rotated = rotateCanvas(base, deltaDeg);
        return rotated.toDataURL('image/jpeg', 0.92);
    }

    function getDefaultCorners(margin = 0.04) {
        return [
            { x: margin, y: margin },
            { x: 1 - margin, y: margin },
            { x: 1 - margin, y: 1 - margin },
            { x: margin, y: 1 - margin }
        ];
    }

    /**
     * Auto-detect document corners using downsampled Sobel edge magnitudes
     * combined with paper-brightness heuristics and convex-quad validation.
     */
    function autoDetectCorners(img) {
        const maxSide = 320;
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
        const w = Math.max(32, Math.round(srcW * scale));
        const h = Math.max(32, Math.round(srcH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;

        // Grayscale buffer
        const gray = new Float32Array(w * h);
        let sumLum = 0;
        for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
            const g = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
            gray[i] = g;
            sumLum += g;
        }
        const avgLum = sumLum / gray.length;

        // 3x3 Gaussian blur
        const blur = new Float32Array(w * h);
        for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
                const idx = y * w + x;
                blur[idx] = (
                    gray[idx - w - 1] + 2 * gray[idx - w] + gray[idx - w + 1] +
                    2 * gray[idx - 1] + 4 * gray[idx] + 2 * gray[idx + 1] +
                    gray[idx + w - 1] + 2 * gray[idx + w] + gray[idx + w + 1]
                ) / 16;
            }
        }

        // Sobel gradient magnitude
        const mag = new Float32Array(w * h);
        let maxMag = 0;
        for (let y = 2; y < h - 2; y++) {
            for (let x = 2; x < w - 2; x++) {
                const idx = y * w + x;
                const gx = -blur[idx - w - 1] + blur[idx - w + 1]
                    - 2 * blur[idx - 1] + 2 * blur[idx + 1]
                    - blur[idx + w - 1] + blur[idx + w + 1];
                const gy = -blur[idx - w - 1] - 2 * blur[idx - w] - blur[idx - w + 1]
                    + blur[idx + w - 1] + 2 * blur[idx + w] + blur[idx + w + 1];
                const m = Math.hypot(gx, gy);
                mag[idx] = m;
                if (m > maxMag) maxMag = m;
            }
        }

        if (maxMag < 15) {
            return getDefaultCorners(0.03);
        }

        const edgeThresh = Math.max(24, maxMag * 0.22);
        const brightThresh = Math.max(115, avgLum * 0.92);

        // Find extreme corners of bright/edge document candidates
        let tl = null, tr = null, br = null, bl = null;
        let minSum = Infinity, maxSum = -Infinity;
        let minDiff = Infinity, maxDiff = -Infinity;
        let count = 0;

        for (let y = 3; y < h - 3; y++) {
            for (let x = 3; x < w - 3; x++) {
                const idx = y * w + x;
                const isStrongEdge = mag[idx] >= edgeThresh;
                const isBrightBorder = blur[idx] >= brightThresh && mag[idx] >= edgeThresh * 0.55;
                if (!isStrongEdge && !isBrightBorder) continue;

                count++;
                const s = x + y;
                const d = x - y;
                if (s < minSum) { minSum = s; tl = { x: x / w, y: y / h }; }
                if (s > maxSum) { maxSum = s; br = { x: x / w, y: y / h }; }
                if (d > maxDiff) { maxDiff = d; tr = { x: x / w, y: y / h }; }
                if (d < minDiff) { minDiff = d; bl = { x: x / w, y: y / h }; }
            }
        }

        if (count < 40 || !tl || !tr || !br || !bl) {
            return getDefaultCorners(0.04);
        }

        const quad = [tl, tr, br, bl];
        const area = polygonArea(quad);
        if (area < 0.16 || !isConvexQuad(quad)) {
            return getDefaultCorners(0.04);
        }

        return quad.map(pt => ({
            x: clamp(pt.x, 0.01, 0.99),
            y: clamp(pt.y, 0.01, 0.99)
        }));
    }

    function polygonArea(pts) {
        let sum = 0;
        for (let i = 0; i < pts.length; i++) {
            const j = (i + 1) % pts.length;
            sum += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
        }
        return Math.abs(sum) / 2;
    }

    function isConvexQuad(pts) {
        let sign = 0;
        for (let i = 0; i < 4; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % 4];
            const c = pts[(i + 2) % 4];
            const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
            if (Math.abs(cross) < 1e-6) return false;
            const s = cross > 0 ? 1 : -1;
            if (sign === 0) sign = s;
            else if (sign !== s) return false;
        }
        return true;
    }

    /**
     * Solve 8x8 linear system A * x = b via Gaussian elimination with partial pivoting
     * to compute projective homography mapping destination (u,v) -> source (x,y).
     */
    function computeHomography(dstPts, srcPts) {
        const A = [];
        const b = [];
        for (let i = 0; i < 4; i++) {
            const u = dstPts[i].x;
            const v = dstPts[i].y;
            const x = srcPts[i].x;
            const y = srcPts[i].y;
            A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
            b.push(x);
            A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
            b.push(y);
        }

        const n = 8;
        for (let col = 0; col < n; col++) {
            let maxRow = col;
            let maxVal = Math.abs(A[col][col]);
            for (let row = col + 1; row < n; row++) {
                const v = Math.abs(A[row][col]);
                if (v > maxVal) {
                    maxVal = v;
                    maxRow = row;
                }
            }
            if (maxRow !== col) {
                [A[col], A[maxRow]] = [A[maxRow], A[col]];
                [b[col], b[maxRow]] = [b[maxRow], b[col]];
            }
            const pivot = A[col][col] || 1e-12;
            for (let row = col + 1; row < n; row++) {
                const factor = A[row][col] / pivot;
                for (let k = col; k < n; k++) {
                    A[row][k] -= factor * A[col][k];
                }
                b[row] -= factor * b[col];
            }
        }

        const h = new Array(8).fill(0);
        for (let row = n - 1; row >= 0; row--) {
            let sum = b[row];
            for (let k = row + 1; k < n; k++) {
                sum -= A[row][k] * h[k];
            }
            h[row] = sum / (A[row][row] || 1e-12);
        }
        return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
    }

    /**
     * Warp document quadrilateral into a crisp straightened rectangle using
     * inverse homography + bilinear interpolation.
     */
    function perspectiveWarp(img, normCorners, maxDim = 1550) {
        const srcCanvas = imageToCanvas(img, 2000);
        const sw = srcCanvas.width;
        const sh = srcCanvas.height;
        const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
        const srcData = srcCtx.getImageData(0, 0, sw, sh).data;

        const srcPts = normCorners.map(c => ({
            x: clamp(c.x, 0, 1) * (sw - 1),
            y: clamp(c.y, 0, 1) * (sh - 1)
        }));

        const widthTop = Math.hypot(srcPts[1].x - srcPts[0].x, srcPts[1].y - srcPts[0].y);
        const widthBot = Math.hypot(srcPts[2].x - srcPts[3].x, srcPts[2].y - srcPts[3].y);
        const heightLeft = Math.hypot(srcPts[3].x - srcPts[0].x, srcPts[3].y - srcPts[0].y);
        const heightRight = Math.hypot(srcPts[2].x - srcPts[1].x, srcPts[2].y - srcPts[1].y);

        let outW = Math.max(60, Math.round(Math.max(widthTop, widthBot)));
        let outH = Math.max(60, Math.round(Math.max(heightLeft, heightRight)));

        if (Math.max(outW, outH) > maxDim) {
            const s = maxDim / Math.max(outW, outH);
            outW = Math.round(outW * s);
            outH = Math.round(outH * s);
        }

        const dstPts = [
            { x: 0, y: 0 },
            { x: outW - 1, y: 0 },
            { x: outW - 1, y: outH - 1 },
            { x: 0, y: outH - 1 }
        ];

        const H = computeHomography(dstPts, srcPts);
        const outCanvas = document.createElement('canvas');
        outCanvas.width = outW;
        outCanvas.height = outH;
        const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
        const outImg = outCtx.createImageData(outW, outH);
        const dst = outImg.data;

        const h0 = H[0], h1 = H[1], h2 = H[2];
        const h3 = H[3], h4 = H[4], h5 = H[5];
        const h6 = H[6], h7 = H[7];

        for (let y = 0; y < outH; y++) {
            const rowOffset = y * outW * 4;
            const y1 = h1 * y + h2;
            const y4 = h4 * y + h5;
            const y7 = h7 * y + 1;

            for (let x = 0; x < outW; x++) {
                const denom = h6 * x + y7;
                const sx = (h0 * x + y1) / denom;
                const sy = (h3 * x + y4) / denom;
                const di = rowOffset + x * 4;

                if (sx >= 0 && sx < sw - 1 && sy >= 0 && sy < sh - 1) {
                    const x0 = sx | 0;
                    const y0 = sy | 0;
                    const fx = sx - x0;
                    const fy = sy - y0;
                    const fx1 = 1 - fx;
                    const fy1 = 1 - fy;

                    const i00 = (y0 * sw + x0) * 4;
                    const i10 = i00 + 4;
                    const i01 = i00 + sw * 4;
                    const i11 = i01 + 4;

                    const w00 = fx1 * fy1;
                    const w10 = fx * fy1;
                    const w01 = fx1 * fy;
                    const w11 = fx * fy;

                    dst[di]     = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
                    dst[di + 1] = srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
                    dst[di + 2] = srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
                    dst[di + 3] = 255;
                } else {
                    const cx = clamp(Math.round(sx), 0, sw - 1);
                    const cy = clamp(Math.round(sy), 0, sh - 1);
                    const si = (cy * sw + cx) * 4;
                    dst[di] = srcData[si];
                    dst[di + 1] = srcData[si + 1];
                    dst[di + 2] = srcData[si + 2];
                    dst[di + 3] = 255;
                }
            }
        }

        outCtx.putImageData(outImg, 0, 0);
        return outCanvas;
    }

    /**
     * Build 2D summed-area table (integral image) of grayscale luminance
     * for O(1) local mean estimation at any window radius.
     */
    function buildIntegralLuminance(data, w, h) {
        const stride = w + 1;
        const sat = new Float64Array(stride * (h + 1));
        for (let y = 0; y < h; y++) {
            let rowSum = 0;
            const yOff = (y + 1) * stride;
            const prevOff = y * stride;
            const imgRow = y * w * 4;
            for (let x = 0; x < w; x++) {
                const p = imgRow + x * 4;
                const lum = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
                rowSum += lum;
                sat[yOff + x + 1] = sat[prevOff + x + 1] + rowSum;
            }
        }
        return sat;
    }

    function getLocalMean(sat, w, h, x, y, radius) {
        const x1 = Math.max(0, x - radius);
        const y1 = Math.max(0, y - radius);
        const x2 = Math.min(w, x + radius + 1);
        const y2 = Math.min(h, y + radius + 1);
        const stride = w + 1;
        const area = (x2 - x1) * (y2 - y1);
        const sum = sat[y2 * stride + x2] - sat[y1 * stride + x2] - sat[y2 * stride + x1] + sat[y1 * stride + x1];
        return sum / (area || 1);
    }

    /**
     * Apply one of 6 document scanner filters:
     * original | photo | document | clear | color | bw
     */
    function applyFilter(sourceCanvas, filterName = 'clear') {
        const w = sourceCanvas.width;
        const h = sourceCanvas.height;
        const out = document.createElement('canvas');
        out.width = w;
        out.height = h;
        const ctx = out.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(sourceCanvas, 0, 0);

        if (filterName === 'original') {
            return out;
        }

        const imgData = ctx.getImageData(0, 0, w, h);
        const d = imgData.data;

        if (filterName === 'photo') {
            // Mild S-curve contrast + natural vibrance
            for (let i = 0; i < d.length; i += 4) {
                d[i]     = clamp((d[i] - 128) * 1.12 + 131, 0, 255);
                d[i + 1] = clamp((d[i + 1] - 128) * 1.12 + 131, 0, 255);
                d[i + 2] = clamp((d[i + 2] - 128) * 1.12 + 131, 0, 255);
            }
            ctx.putImageData(imgData, 0, 0);
            return out;
        }

        const sat = buildIntegralLuminance(d, w, h);
        const radius = Math.max(14, Math.round(Math.min(w, h) * 0.045));

        if (filterName === 'document') {
            // Balanced brightening + readable contrast preserving paper & ink tones
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const p = (y * w + x) * 4;
                    const localBg = Math.max(45, getLocalMean(sat, w, h, x, y, radius));
                    const gain = Math.min(2.1, 242 / localBg);
                    const blend = 0.62;
                    for (let c = 0; c < 3; c++) {
                        const normVal = d[p + c] * (1 - blend + blend * gain);
                        // Stretch contrast gently
                        const stretched = (normVal - 26) * (255 / 212);
                        d[p + c] = clamp(stretched, 0, 255);
                    }
                }
            }
            ctx.putImageData(imgData, 0, 0);
            return out;
        }

        if (filterName === 'clear') {
            // Signature scanner whitening: removes shadows, bleaches paper to pure white, sharpens dark text
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const p = (y * w + x) * 4;
                    const r = d[p], g = d[p + 1], b = d[p + 2];
                    const localBg = Math.max(40, getLocalMean(sat, w, h, x, y, radius));
                    const gain = Math.min(2.8, 252 / localBg);

                    let nr = r * gain;
                    let ng = g * gain;
                    let nb = b * gain;

                    const lum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
                    if (lum > 214) {
                        // Clean paper background to pure white
                        d[p] = 255;
                        d[p + 1] = 255;
                        d[p + 2] = 255;
                    } else {
                        // Crisp dark ink while retaining subtle ink color
                        const factor = lum < 140 ? 0.72 : (0.72 + ((lum - 140) / 74) * 0.45);
                        d[p]     = clamp(nr * factor, 0, 255);
                        d[p + 1] = clamp(ng * factor, 0, 255);
                        d[p + 2] = clamp(nb * factor, 0, 255);
                    }
                }
            }
            ctx.putImageData(imgData, 0, 0);
            return out;
        }

        if (filterName === 'color') {
            // Clean white background + boosted color saturation for highlights, stamps & charts
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const p = (y * w + x) * 4;
                    const localBg = Math.max(40, getLocalMean(sat, w, h, x, y, radius));
                    const gain = Math.min(2.6, 250 / localBg);
                    let nr = clamp(d[p] * gain, 0, 255);
                    let ng = clamp(d[p + 1] * gain, 0, 255);
                    let nb = clamp(d[p + 2] * gain, 0, 255);

                    const lum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
                    const satBoost = 1.42;
                    nr = lum + (nr - lum) * satBoost;
                    ng = lum + (ng - lum) * satBoost;
                    nb = lum + (nb - lum) * satBoost;

                    if (lum > 224 && Math.max(nr, ng, nb) - Math.min(nr, ng, nb) < 28) {
                        d[p] = d[p + 1] = d[p + 2] = 255;
                    } else {
                        d[p]     = clamp((nr - 18) * 1.12, 0, 255);
                        d[p + 1] = clamp((ng - 18) * 1.12, 0, 255);
                        d[p + 2] = clamp((nb - 18) * 1.12, 0, 255);
                    }
                }
            }
            ctx.putImageData(imgData, 0, 0);
            return out;
        }

        if (filterName === 'bw') {
            // High-contrast monochrome adaptive thresholding with smooth anti-aliased edges
            const bwRadius = Math.max(12, Math.round(Math.min(w, h) * 0.032));
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const p = (y * w + x) * 4;
                    const lum = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
                    const localMean = getLocalMean(sat, w, h, x, y, bwRadius);
                    const diff = lum - (localMean * 0.88);

                    let val;
                    if (diff < -12) val = 0;
                    else if (diff > 10) val = 255;
                    else val = clamp(((diff + 12) / 22) * 255, 0, 255);

                    d[p] = d[p + 1] = d[p + 2] = val;
                }
            }
            ctx.putImageData(imgData, 0, 0);
            return out;
        }

        return out;
    }

    function clamp(v, min, max) {
        return v < min ? min : (v > max ? max : v);
    }

    return {
        loadImage,
        imageToCanvas,
        rotateCanvas,
        rotateDataUrl,
        getDefaultCorners,
        autoDetectCorners,
        perspectiveWarp,
        applyFilter
    };
})();
