package expo.modules.recorte

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

// Recorte automatico (Android): ML Kit Subject Segmentation.
class RecorteModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Recorte")

    AsyncFunction("disponivel") { true }

    AsyncFunction("recortar") { uri: String, promise: Promise ->
      val ctx = appContext.reactContext
      if (ctx == null) { promise.reject("indisponivel", "Sem contexto", null); return@AsyncFunction }
      try {
        val foto = abrirReduzida(ctx, Uri.parse(uri), 1600)
          ?: run { promise.reject("arquivo", "Nao foi possivel abrir a foto.", null); return@AsyncFunction }
        val opcoes = SubjectSegmenterOptions.Builder().enableForegroundBitmap().build()
        val segmentador = SubjectSegmentation.getClient(opcoes)
        segmentador.process(InputImage.fromBitmap(foto, 0))
          .addOnSuccessListener { r ->
            val fg = r.foregroundBitmap
            if (fg == null) { promise.reject("nada", "Nenhuma pessoa ou objeto encontrado.", null); return@addOnSuccessListener }
            val cortado = cortarTransparente(fg)
            if (cortado == null) { promise.reject("nada", "Nenhuma pessoa ou objeto encontrado.", null); return@addOnSuccessListener }
            val destino = File(ctx.cacheDir, "recorte-${UUID.randomUUID()}.png")
            FileOutputStream(destino).use { cortado.compress(Bitmap.CompressFormat.PNG, 100, it) }
            promise.resolve(mapOf("uri" to Uri.fromFile(destino).toString(), "largura" to cortado.width, "altura" to cortado.height))
          }
          .addOnFailureListener { e ->
            // Primeira vez: o Play services ainda pode estar baixando o modelo.
            val msg = e.message ?: ""
            if (msg.contains("download", true) || msg.contains("Waiting", true)) promise.reject("baixando", msg, e)
            else promise.reject("nada", msg, e)
          }
      } catch (e: Exception) {
        promise.reject("nada", e.message ?: "erro", e)
      }
    }
  }

  private fun abrirReduzida(ctx: android.content.Context, uri: Uri, lado: Int): Bitmap? {
    val so = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    ctx.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, so) }
    var amostra = 1
    while (so.outWidth / amostra > lado * 2 || so.outHeight / amostra > lado * 2) amostra *= 2
    val op = BitmapFactory.Options().apply { inSampleSize = amostra }
    var bmp = ctx.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, op) } ?: return null
    // Gira conforme o EXIF (foto tirada em pe vem deitada por dentro).
    val giro = try {
      ctx.contentResolver.openInputStream(uri)?.use {
        when (ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
          ExifInterface.ORIENTATION_ROTATE_90 -> 90f
          ExifInterface.ORIENTATION_ROTATE_180 -> 180f
          ExifInterface.ORIENTATION_ROTATE_270 -> 270f
          else -> 0f
        }
      } ?: 0f
    } catch (_: Exception) { 0f }
    val maior = maxOf(bmp.width, bmp.height)
    val escala = if (maior > lado) lado.toFloat() / maior else 1f
    if (giro != 0f || escala != 1f) {
      val m = Matrix().apply { postScale(escala, escala); postRotate(giro) }
      bmp = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
    }
    return bmp
  }

  // Corta as bordas totalmente transparentes em volta do recorte.
  private fun cortarTransparente(b: Bitmap): Bitmap? {
    val w = b.width; val h = b.height
    val px = IntArray(w * h); b.getPixels(px, 0, w, 0, 0, w, h)
    var minX = w; var minY = h; var maxX = -1; var maxY = -1
    for (y in 0 until h) for (x in 0 until w) {
      if ((px[y * w + x] ushr 24) > 10) {
        if (x < minX) minX = x; if (x > maxX) maxX = x
        if (y < minY) minY = y; if (y > maxY) maxY = y
      }
    }
    if (maxX < minX || maxY < minY) return null
    return Bitmap.createBitmap(b, minX, minY, maxX - minX + 1, maxY - minY + 1)
  }
}
