package expo.modules.receiptscanner

import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import kotlin.math.abs

// Sample locally at a bounded resolution. Only summary measurements cross the bridge.
internal fun photoQuality(context: Context, path: String): Map<String, Double>? {
  val uri = Uri.parse(path)
  if (uri.scheme != "file" && uri.scheme != "content") return null
  val resolver = context.contentResolver
  val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
  if (options.outWidth <= 0 || options.outHeight <= 0 ||
      options.outWidth.toLong() * options.outHeight > 40_000_000L ||
      maxOf(options.outWidth, options.outHeight) > 16000) return null
  val shortSide = minOf(options.outWidth, options.outHeight)
  options.inJustDecodeBounds = false
  options.inSampleSize = 1
  while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize > 960) {
    options.inSampleSize *= 2
  }
  val bitmap = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) } ?: return null
  try {
    val w = bitmap.width
    val h = bitmap.height
    if (minOf(w, h) < 8) return null
    val gray = IntArray(w * h)
    bitmap.getPixels(gray, 0, w, 0, 0, w, h)
    var light = 0L
    for (i in gray.indices) {
      val p = gray[i]
      gray[i] = (77 * (p shr 16 and 255) + 150 * (p shr 8 and 255) + 29 * (p and 255)) shr 8
      light += gray[i]
    }
    var edges = 0
    var margin = 0
    var borderEdges = 0
    var contrast = 0L
    for (y in 1 until h - 1) for (x in 1 until w - 1) {
      val i = y * w + x
      val slope = abs(4 * gray[i] - gray[i-1] - gray[i+1] - gray[i-w] - gray[i+w])
      val border = x <= w / 40 || x >= w - w / 40 || y <= h / 40 || y >= h - h / 40
      if (border) margin++
      if (slope > 80) {
        edges++
        if (border) borderEdges++
      }
      contrast += slope
    }
    val area = (w - 2) * (h - 2)
    return mapOf("light" to light.toDouble() / gray.size, "detail" to contrast.toDouble() / area,
      "edgeDensity" to edges.toDouble() / area, "borderDensity" to borderEdges.toDouble() / maxOf(1, margin),
      "shortSide" to shortSide.toDouble())
  } finally {
    bitmap.recycle()
  }
}
