Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'

Add-Type -ReferencedAssemblies 'System.Drawing' -Language CSharp -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class BrandingTools
{
    public static Bitmap RemoveEdgeBackground(Bitmap source)
    {
        Bitmap bitmap = new Bitmap(source.Width, source.Height, PixelFormat.Format32bppArgb);
        using (Graphics g = Graphics.FromImage(bitmap))
        {
            g.DrawImage(source, 0, 0, source.Width, source.Height);
        }

        Rectangle rect = new Rectangle(0, 0, bitmap.Width, bitmap.Height);
        BitmapData data = bitmap.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
        int stride = data.Stride;
        int length = stride * bitmap.Height;
        byte[] bytes = new byte[length];
        Marshal.Copy(data.Scan0, bytes, 0, length);

        int width = bitmap.Width;
        int height = bitmap.Height;
        bool[] visited = new bool[width * height];
        Queue<int> queue = new Queue<int>();

        Action<int, int> enqueue = (x, y) =>
        {
            if (x < 0 || y < 0 || x >= width || y >= height) return;
            int idx = y * width + x;
            if (visited[idx]) return;
            visited[idx] = true;
            if (IsBackground(bytes, stride, x, y)) queue.Enqueue(idx);
        };

        for (int x = 0; x < width; x++)
        {
            enqueue(x, 0);
            enqueue(x, height - 1);
        }

        for (int y = 0; y < height; y++)
        {
            enqueue(0, y);
            enqueue(width - 1, y);
        }

        while (queue.Count > 0)
        {
            int idx = queue.Dequeue();
            int x = idx % width;
            int y = idx / width;
            if (!IsBackground(bytes, stride, x, y)) continue;

            int offset = (y * stride) + (x * 4);
            bytes[offset + 3] = 0;
            bytes[offset + 2] = 255;
            bytes[offset + 1] = 255;
            bytes[offset + 0] = 255;

            enqueue(x + 1, y);
            enqueue(x - 1, y);
            enqueue(x, y + 1);
            enqueue(x, y - 1);
        }

        Marshal.Copy(bytes, 0, data.Scan0, length);
        bitmap.UnlockBits(data);
        return bitmap;
    }

    public static Rectangle GetContentBounds(Bitmap bitmap)
    {
        Rectangle rect = new Rectangle(0, 0, bitmap.Width, bitmap.Height);
        BitmapData data = bitmap.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        int stride = data.Stride;
        int length = stride * bitmap.Height;
        byte[] bytes = new byte[length];
        Marshal.Copy(data.Scan0, bytes, 0, length);
        bitmap.UnlockBits(data);

        int minX = bitmap.Width;
        int minY = bitmap.Height;
        int maxX = -1;
        int maxY = -1;

        for (int y = 0; y < bitmap.Height; y++)
        {
            for (int x = 0; x < bitmap.Width; x++)
            {
                int offset = (y * stride) + (x * 4);
                byte alpha = bytes[offset + 3];
                if (alpha == 0) continue;
                if (x < minX) minX = x;
                if (y < minY) minY = y;
                if (x > maxX) maxX = x;
                if (y > maxY) maxY = y;
            }
        }

        if (maxX < 0 || maxY < 0)
        {
            throw new InvalidOperationException("No visible pixels found in source icon.");
        }

        return new Rectangle(minX, minY, maxX - minX + 1, maxY - minY + 1);
    }

    public static Bitmap CreateMonochrome(Bitmap source)
    {
        Bitmap mono = new Bitmap(source.Width, source.Height, PixelFormat.Format32bppArgb);
        Rectangle rect = new Rectangle(0, 0, source.Width, source.Height);
        BitmapData srcData = source.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        BitmapData dstData = mono.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);

        int stride = srcData.Stride;
        int length = stride * source.Height;
        byte[] src = new byte[length];
        byte[] dst = new byte[length];
        Marshal.Copy(srcData.Scan0, src, 0, length);

        for (int i = 0; i < length; i += 4)
        {
            byte alpha = src[i + 3];
            if (alpha == 0) continue;
            dst[i + 0] = 255;
            dst[i + 1] = 255;
            dst[i + 2] = 255;
            dst[i + 3] = alpha;
        }

        Marshal.Copy(dst, 0, dstData.Scan0, length);
        source.UnlockBits(srcData);
        mono.UnlockBits(dstData);
        return mono;
    }

    private static bool IsBackground(byte[] bytes, int stride, int x, int y)
    {
        int offset = (y * stride) + (x * 4);
        byte b = bytes[offset + 0];
        byte g = bytes[offset + 1];
        byte r = bytes[offset + 2];
        byte a = bytes[offset + 3];
        if (a == 0) return false;
        int max = Math.Max(r, Math.Max(g, b));
        int min = Math.Min(r, Math.Min(g, b));
        return min >= 228 && (max - min) <= 22;
    }
}
"@

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$assetsDir = Join-Path (Split-Path -Parent $scriptDir) 'assets\images'

$sourcePath = Join-Path $assetsDir 'icon-transparent.png'
$cleanPath = Join-Path $assetsDir 'icon-transparent-clean.png'
$iconPath = Join-Path $assetsDir 'icon.png'
$adaptiveBgPath = Join-Path $assetsDir 'android-icon-background.png'
$adaptiveFgPath = Join-Path $assetsDir 'android-icon-foreground.png'
$adaptiveMonoPath = Join-Path $assetsDir 'android-icon-monochrome.png'
$faviconPath = Join-Path $assetsDir 'favicon.png'
$splashPath = Join-Path $assetsDir 'splash-icon.png'

$bgDark = [System.Drawing.Color]::FromArgb(255, 9, 21, 34)
$bgMid = [System.Drawing.Color]::FromArgb(255, 15, 52, 83)
$bgAccent = [System.Drawing.Color]::FromArgb(255, 25, 196, 232)

function New-ArgbBitmap([int]$width, [int]$height) {
  return New-Object System.Drawing.Bitmap($width, $height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
}

function Save-Png([System.Drawing.Bitmap]$bitmap, [string]$path) {
  $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
}

function Use-HighQuality([System.Drawing.Graphics]$graphics) {
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
}

function Draw-GradientBackground([System.Drawing.Graphics]$graphics, [int]$width, [int]$height) {
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    [System.Drawing.Rectangle]::new(0, 0, $width, $height),
    $bgDark,
    $bgMid,
    35
  )
  $graphics.FillRectangle($brush, 0, 0, $width, $height)
  $brush.Dispose()

  $accentBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(42, $bgAccent.R, $bgAccent.G, $bgAccent.B))
  $graphics.FillEllipse($accentBrush, [int]($width * 0.58), [int]($height * 0.08), [int]($width * 0.36), [int]($height * 0.36))
  $accentBrush.Dispose()
}

function Draw-CenteredLogo([System.Drawing.Graphics]$graphics, [System.Drawing.Bitmap]$logo, [int]$canvasWidth, [int]$canvasHeight, [double]$maxScaleRatio, [int]$offsetY = 0) {
  $ratio = [Math]::Min(($canvasWidth * $maxScaleRatio) / $logo.Width, ($canvasHeight * $maxScaleRatio) / $logo.Height)
  $drawWidth = [int][Math]::Round($logo.Width * $ratio)
  $drawHeight = [int][Math]::Round($logo.Height * $ratio)
  $left = [int][Math]::Round(($canvasWidth - $drawWidth) / 2)
  $top = [int][Math]::Round((($canvasHeight - $drawHeight) / 2) + $offsetY)
  $graphics.DrawImage($logo, [System.Drawing.Rectangle]::new($left, $top, $drawWidth, $drawHeight))
}

$sourceRaw = [System.Drawing.Bitmap]::FromFile($sourcePath)
$source = [BrandingTools]::RemoveEdgeBackground($sourceRaw)
$sourceRaw.Dispose()
Save-Png $source $cleanPath

$bounds = [BrandingTools]::GetContentBounds($source)
$logo = $source.Clone($bounds, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)

$icon = New-ArgbBitmap 1024 1024
$iconGraphics = [System.Drawing.Graphics]::FromImage($icon)
Use-HighQuality $iconGraphics
Draw-GradientBackground $iconGraphics 1024 1024
Draw-CenteredLogo $iconGraphics $logo 1024 1024 0.72 8
$iconGraphics.Dispose()
Save-Png $icon $iconPath

$adaptiveBg = New-ArgbBitmap 1024 1024
$adaptiveBgGraphics = [System.Drawing.Graphics]::FromImage($adaptiveBg)
Use-HighQuality $adaptiveBgGraphics
Draw-GradientBackground $adaptiveBgGraphics 1024 1024
$adaptiveBgGraphics.Dispose()
Save-Png $adaptiveBg $adaptiveBgPath

$adaptiveFg = New-ArgbBitmap 1024 1024
$adaptiveFgGraphics = [System.Drawing.Graphics]::FromImage($adaptiveFg)
Use-HighQuality $adaptiveFgGraphics
Draw-CenteredLogo $adaptiveFgGraphics $logo 1024 1024 0.68 6
$adaptiveFgGraphics.Dispose()
Save-Png $adaptiveFg $adaptiveFgPath

$adaptiveMono = [BrandingTools]::CreateMonochrome($adaptiveFg)
Save-Png $adaptiveMono $adaptiveMonoPath

$favicon = New-ArgbBitmap 256 256
$faviconGraphics = [System.Drawing.Graphics]::FromImage($favicon)
Use-HighQuality $faviconGraphics
Draw-GradientBackground $faviconGraphics 256 256
Draw-CenteredLogo $faviconGraphics $logo 256 256 0.72 2
$faviconGraphics.Dispose()
Save-Png $favicon $faviconPath

$splash = New-ArgbBitmap 1400 1400
$splashGraphics = [System.Drawing.Graphics]::FromImage($splash)
Use-HighQuality $splashGraphics
Draw-CenteredLogo $splashGraphics $logo 1400 1400 0.78 -14
$splashGraphics.Dispose()
Save-Png $splash $splashPath

$adaptiveMono.Dispose()
$favicon.Dispose()
$splash.Dispose()
$adaptiveFg.Dispose()
$adaptiveBg.Dispose()
$icon.Dispose()
$logo.Dispose()
$source.Dispose()

Write-Output 'Driver branding assets regenerated.'
