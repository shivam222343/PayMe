package `in`.payme.merchant.messagelistener

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class PaymentNotificationListenerService : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return

    val pkg = sbn.packageName ?: return
    if (pkg == applicationContext.packageName) return

    val notification = sbn.notification ?: return
    val flags = notification.flags
    if ((flags and Notification.FLAG_ONGOING_EVENT) != 0) return
    if ((flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

    val extras = notification.extras ?: return
    val parts = LinkedHashSet<String>()

    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim()
    val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim()
    val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim()
    val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim()

    if (!title.isNullOrEmpty()) parts.add(title)
    if (!bigText.isNullOrEmpty()) parts.add(bigText)
    if (!text.isNullOrEmpty()) parts.add(text)
    if (!subText.isNullOrEmpty()) parts.add(subText)

    val textLines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
    if (textLines != null && textLines.isNotEmpty()) {
      val latestLine = textLines.lastOrNull()?.toString()?.trim()
      if (!latestLine.isNullOrEmpty()) parts.add(latestLine)
    }

    val combined = parts.joinToString(" ").replace(Regex("\\s+"), " ").trim()
    if (combined.length < 6) return

    val sender = title ?: pkg
    val receivedAt = if (sbn.postTime > 0L) sbn.postTime else System.currentTimeMillis()
    val messageId = "notif_${pkg}_${sbn.id}_${receivedAt}_${combined.hashCode()}"

    PaymentMessageEventBus.dispatch(
      PaymentMessageEvent(
        channel = "NOTIFICATION",
        sender = sender,
        packageName = pkg,
        text = combined,
        receivedAt = receivedAt,
        messageId = messageId,
      ),
    )
  }
}
