package expo.modules.receiptscanner

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.net.Uri
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.Serializable
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// Expo persists the contract input across activity recreation. The sender is
// only needed at launch. Never serialize the permission to start the scanner.
private class ScanInput(@Transient val sender: IntentSender?) : Serializable

private class ScanContract : AppContextActivityResultContract<ScanInput, String?> {
  override fun createIntent(context: Context, input: ScanInput): Intent {
    val request = IntentSenderRequest.Builder(requireNotNull(input.sender)).build()
    return StartIntentSenderForResult().createIntent(context, request)
  }

  // null means the user canceled. An empty result signals a recoverable failure.
  override fun parseResult(input: ScanInput, resultCode: Int, intent: Intent?): String? {
    if (resultCode == Activity.RESULT_CANCELED) {
      return if (intent?.hasExtra(StartIntentSenderForResult.EXTRA_SEND_INTENT_EXCEPTION) == true) "" else null
    }
    if (resultCode != Activity.RESULT_OK || intent == null) return ""
    return try {
      val uri = GmsDocumentScanningResult.fromActivityResultIntent(intent)
        ?.pages?.singleOrNull()?.imageUri ?: return ""
      when (uri.scheme) {
        "file" -> if (uri.authority.isNullOrEmpty() && uri.path?.startsWith("/") == true) uri.toString() else ""
        "content" -> if (!uri.authority.isNullOrBlank()) uri.toString() else ""
        else -> ""
      }
    } catch (_: RuntimeException) {
      ""
    }
  }
}

class ReceiptScannerModule : Module() {
  private lateinit var launcher: AppContextActivityResultLauncher<ScanInput, String?>
  private val pending = AtomicReference<String?>(null)
  private val scanning = AtomicBoolean(false)

  override fun definition() = ModuleDefinition {
    Name("ReceiptScanner")

    RegisterActivityContracts {
      launcher = registerForActivityResult(ScanContract()) { _, result ->
        pending.set(result)
      }
    }

    AsyncFunction("getPendingScanAsync") { -> pending.getAndSet(null) }

    AsyncFunction("photoQualityAsync") Coroutine { uri: String ->
      val context = appContext.reactContext ?: return@Coroutine null
      withContext(Dispatchers.IO) {
        try {
          photoQuality(context, uri)
        } catch (_: Exception) {
          null
        }
      }
    }

    AsyncFunction("scanAsync") Coroutine { ->
      if (!scanning.compareAndSet(false, true)) return@Coroutine ""
      try {
        val activity = requireNotNull(appContext.currentActivity)
        val options = GmsDocumentScannerOptions.Builder()
          .setPageLimit(1)
          .setGalleryImportAllowed(false)
          .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
          .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
          .build()
        val task = GmsDocumentScanning.getClient(options).getStartScanIntent(activity)
        // First use can download the Play services component. Only time out
        // preparation, never interrupt the user while framing or editing.
        val sender = withContext(Dispatchers.IO) { Tasks.await(task, 60, TimeUnit.SECONDS) }
        withContext(Dispatchers.Main) {
          if (activity !== appContext.currentActivity || activity.isFinishing || activity.isDestroyed) {
            return@withContext ""
          }
          launcher.launch(ScanInput(sender))
        }
      } catch (error: CancellationException) {
        throw error
      } catch (_: Exception) {
        ""
      } finally {
        scanning.set(false)
      }
    }
  }
}
