package `in`.payme.merchant.messagelistener

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

class PaymentSmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

    val messages = try {
      Telephony.Sms.Intents.getMessagesFromIntent(intent)
    } catch (_: Throwable) {
      null
    } ?: return

    if (messages.isEmpty()) return

    // Group multi-part SMS chunks by sender into a single complete message
    val groupedBodies = LinkedHashMap<String, StringBuilder>()
    val timestamps = HashMap<String, Long>()

    for (sms in messages) {
      val sender = sms.displayOriginatingAddress ?: sms.originatingAddress ?: "SMS"
      val body = sms.displayMessageBody ?: sms.messageBody ?: continue
      val sb = groupedBodies.getOrPut(sender) { StringBuilder() }
      sb.append(body)
      val ts = sms.timestampMillis
      if (ts > 0L) {
        timestamps[sender] = ts
      }
    }

    for ((sender, bodyBuilder) in groupedBodies) {
      val fullText = bodyBuilder.toString().trim()
      if (fullText.isEmpty()) continue
      val receivedAt = timestamps[sender] ?: System.currentTimeMillis()
      val messageId = "sms_${sender}_${receivedAt}_${fullText.hashCode()}"

      PaymentMessageEventBus.dispatch(
        PaymentMessageEvent(
          channel = "SMS",
          sender = sender,
          packageName = "android.sms",
          text = fullText,
          receivedAt = receivedAt,
          messageId = messageId,
        ),
      )
    }
  }
}
