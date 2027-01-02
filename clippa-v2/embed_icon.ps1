# Generates a crisp multi-resolution ClippaClippa v2 Windows .ico and embeds it into a PE executable.
param(
    [Parameter(Mandatory = $true)]
    [string]$ExePath,
    [string]$IcoPath = (Join-Path $PSScriptRoot "native\clippa.ico")
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

function New-ClippaIconPngBytes {
    param([int]$Size)
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $pad = [float]($Size * 0.04)
    $w = [float]($Size - 2.0 * $pad)
    $r = [float]($w * 0.23)
    $d = $r * 2.0

    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc($pad, $pad, $d, $d, 180, 90)
    $path.AddArc($pad + $w - $d, $pad, $d, $d, 270, 90)
    $path.AddArc($pad + $w - $d, $pad + $w - $d, $d, $d, 0, 90)
    $path.AddArc($pad, $pad + $w - $d, $d, $d, 90, 90)
    $path.CloseFigure()

    $rect = New-Object System.Drawing.RectangleF($pad, $pad, $w, $w)
    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $rect,
        [System.Drawing.Color]::FromArgb(255, 92, 168, 255),
        [System.Drawing.Color]::FromArgb(255, 45, 128, 240),
        45.0
    )
    $g.FillPath($bgBrush, $path)

    # Play triangle matching index.html brand mark
    $pts = [System.Drawing.PointF[]]@(
        (New-Object System.Drawing.PointF([float]($Size * 0.375), [float]($Size * 0.295))),
        (New-Object System.Drawing.PointF([float]($Size * 0.725), [float]($Size * 0.500))),
        (New-Object System.Drawing.PointF([float]($Size * 0.375), [float]($Size * 0.705)))
    )
    $triBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 6, 17, 31))
    $g.FillPolygon($triBrush, $pts)

    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()

    $ms.Dispose()
    $triBrush.Dispose()
    $bgBrush.Dispose()
    $path.Dispose()
    $g.Dispose()
    $bmp.Dispose()
    return ,$bytes
}

$sizes = @(16, 32, 48, 256)
$images = @()
foreach ($s in $sizes) {
    $png = New-ClippaIconPngBytes -Size $s
    $images += [PSCustomObject]@{ Size = $s; Bytes = $png }
}

# Build .ico file (modern Vista+ PNG-compressed entries)
$icoStream = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($icoStream)
$bw.Write([uint16]0)                  # Reserved
$bw.Write([uint16]1)                  # Type = 1 (ICO)
$bw.Write([uint16]$images.Count)      # Image count

$offset = 6 + (16 * $images.Count)
foreach ($img in $images) {
    $dimByte = if ($img.Size -ge 256) { [byte]0 } else { [byte]$img.Size }
    $bw.Write($dimByte)               # Width
    $bw.Write($dimByte)               # Height
    $bw.Write([byte]0)                # ColorCount
    $bw.Write([byte]0)                # Reserved
    $bw.Write([uint16]1)              # Planes
    $bw.Write([uint16]32)             # BitCount
    $bw.Write([uint32]$img.Bytes.Length)
    $bw.Write([uint32]$offset)
    $offset += $img.Bytes.Length
}
foreach ($img in $images) {
    $bw.Write($img.Bytes)
}
$bw.Flush()
$icoDir = Split-Path $IcoPath -Parent
if ($icoDir -and -not (Test-Path $icoDir)) { New-Item -ItemType Directory -Path $icoDir -Force | Out-Null }
[System.IO.File]::WriteAllBytes($IcoPath, $icoStream.ToArray())
$bw.Dispose()
$icoStream.Dispose()

# Embed RT_ICON (3) and RT_GROUP_ICON (14, ID=1) into the executable
if (-not ("ClippaIconEmbedder" -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Runtime.InteropServices;

public static class ClippaIconEmbedder {
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr BeginUpdateResourceW(string pFileName, bool bDeleteExistingResources);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool UpdateResourceW(IntPtr hUpdate, IntPtr lpType, IntPtr lpName, ushort wLanguage, byte[] lpData, uint cbData);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool EndUpdateResourceW(IntPtr hUpdate, bool fDiscard);

    public static void Embed(string exePath, string icoPath) {
        byte[] ico = File.ReadAllBytes(icoPath);
        int count = BitConverter.ToUInt16(ico, 4);
        IntPtr hUpdate = BeginUpdateResourceW(exePath, false);
        if (hUpdate == IntPtr.Zero) throw new InvalidOperationException("BeginUpdateResourceW failed: " + Marshal.GetLastWin32Error());

        try {
            using (var grp = new MemoryStream())
            using (var gw = new BinaryWriter(grp)) {
                gw.Write((ushort)0);
                gw.Write((ushort)1);
                gw.Write((ushort)count);

                for (int i = 0; i < count; i++) {
                    int entryOff = 6 + i * 16;
                    byte w = ico[entryOff + 0];
                    byte h = ico[entryOff + 1];
                    byte cc = ico[entryOff + 2];
                    byte res = ico[entryOff + 3];
                    ushort planes = BitConverter.ToUInt16(ico, entryOff + 4);
                    ushort bpp = BitConverter.ToUInt16(ico, entryOff + 6);
                    uint bytesInRes = BitConverter.ToUInt32(ico, entryOff + 8);
                    uint imgOff = BitConverter.ToUInt32(ico, entryOff + 12);

                    byte[] imgBytes = new byte[bytesInRes];
                    Buffer.BlockCopy(ico, (int)imgOff, imgBytes, 0, (int)bytesInRes);

                    ushort iconId = (ushort)(i + 1);
                    if (!UpdateResourceW(hUpdate, (IntPtr)3, (IntPtr)iconId, 0x0409, imgBytes, bytesInRes)) {
                        throw new InvalidOperationException("UpdateResourceW(RT_ICON) failed: " + Marshal.GetLastWin32Error());
                    }

                    gw.Write(w);
                    gw.Write(h);
                    gw.Write(cc);
                    gw.Write(res);
                    gw.Write(planes);
                    gw.Write(bpp);
                    gw.Write(bytesInRes);
                    gw.Write(iconId);
                }
                gw.Flush();
                byte[] grpBytes = grp.ToArray();
                if (!UpdateResourceW(hUpdate, (IntPtr)14, (IntPtr)1, 0x0409, grpBytes, (uint)grpBytes.Length)) {
                    throw new InvalidOperationException("UpdateResourceW(RT_GROUP_ICON) failed: " + Marshal.GetLastWin32Error());
                }
            }
            if (!EndUpdateResourceW(hUpdate, false)) {
                throw new InvalidOperationException("EndUpdateResourceW failed: " + Marshal.GetLastWin32Error());
            }
        } catch {
            EndUpdateResourceW(hUpdate, true);
            throw;
        }
    }
}
"@
}

$fullExe = (Resolve-Path $ExePath).Path
$fullIco = (Resolve-Path $IcoPath).Path
[ClippaIconEmbedder]::Embed($fullExe, $fullIco)
Write-Host "[ClippaClippa v2] Embedded multi-resolution Windows icon into $(Split-Path $fullExe -Leaf)" -ForegroundColor Cyan
