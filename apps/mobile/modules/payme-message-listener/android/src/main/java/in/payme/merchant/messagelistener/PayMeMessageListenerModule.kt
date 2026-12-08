package `in`.payme.merchant.messagelistener

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import android.provider.Telephony
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PayMeMessageListenerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PayMeMessageListener")

    Events("onPaymentMessage")

    OnCreate {
      PaymentMessageEventBus.setEmitter { payload ->
        sendEvent("onPaymentMessage", payload)
      }
    }

    OnDestroy {
      PaymentMessageEventBus.setEmitter(null)
    }

    AsyncFunction("hasSmsPermissions") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val receiveGranted =
        context.checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED
      val readGranted =
        context.checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
      receiveGranted && readGranted
    }

    AsyncFunction("isNotificationAccessEnabled") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val enabledListeners = Settings.Secure.getString(
        context.contentResolver,
        "enabled_notification_listeners",
      ) ?: return@AsyncFunction false
      enabledListeners.contains(context.packageName)
    }

    AsyncFunction("openNotificationAccessSettings") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      try {
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        true
      } catch (_: Throwable) {
        try {
          val fallback = Intent(Settings.ACTION_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          context.startActivity(fallback)
          true
        } catch (_: Throwable) {
          false
        }
      }
    }

    AsyncFunction("openAppPermissionsSettings") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      try {
        val intent = Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.fromParts("package", context.packageName, null),
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        true
      } catch (_: Throwable) {
        false
      }
    }

    AsyncFunction("drainPendingEvents") {
      PaymentMessageEventBus.drainPending()
    }

    AsyncFunction("getRecentInboxSms") { sinceTimestampMs: Double, limit: Int ->
      val context = appContext.reactContext ?: return@AsyncFunction emptyList<Map<String, Any>>()
      if (context.checkSelfPermission(Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
        return@AsyncFunction emptyList<Map<String, Any>>()
      }

      readInboxSince(context, sinceTimestampMs.toLong(), limit.coerceIn(1, 30))
    }
  }

  private fun readInboxSince(
    context: Context,
    sinceMs: Long,
    limit: Int,
  ): List<Map<String, Any>> {
    val results = ArrayList<Map<String, Any>>()
    val projection = arrayOf(
      Telephony.Sms._ID,
      Telephony.Sms.ADDRESS,
      Telephony.Sms.BODY,
      Telephony.Sms.DATE,
    )

    try {
      context.contentResolver.query(
        Telephony.Sms.Inbox.CONTENT_URI,
        projection,
        "${Telephony.Sms.DATE} >= ?",
        arrayOf(sinceMs.toString()),
        "${Telephony.Sms.DATE} DESC",
      )?.use { cursor ->
        val idIdx = cursor.getColumnIndex(Telephony.Sms._ID)
        val addrIdx = cursor.getColumnIndex(Telephony.Sms.ADDRESS)
        val bodyIdx = cursor.getColumnIndex(Telephony.Sms.BODY)
        val dateIdx = cursor.getColumnIndex(Telephony.Sms.DATE)

        while (cursor.moveToNext() && results.size < limit) {
          val rowId = if (idIdx >= 0) cursor.getLong(idIdx) else 0L
          val sender = (if (addrIdx >= 0) cursor.getString(addrIdx) else null) ?: "SMS"
          val body = (if (bodyIdx >= 0) cursor.getString(bodyIdx) else null)?.trim() ?: ""
          val dateMs = if (dateIdx >= 0) cursor.getLong(dateIdx) else 0L

          if (body.length < 6) continue
          results.add(
            mapOf(
              "channel" to "SMS",
              "sender" to sender,
              "packageName" to "android.sms",
              "text" to body.replace(Regex("\\s+"), " "),
              "receivedAt" to dateMs.toDouble(),
              "messageId" to "inbox_${rowId}_${dateMs}",
            ),
          )
        }
      }
    } catch (_: Throwable) {
      return emptyList()
    }

    return results
  }
}
