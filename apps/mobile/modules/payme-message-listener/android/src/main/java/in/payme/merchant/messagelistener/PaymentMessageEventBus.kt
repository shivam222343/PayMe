package `in`.payme.merchant.messagelistener

import android.os.Handler
import android.os.Looper
import java.util.LinkedHashSet

data class PaymentMessageEvent(
  val channel: String,
  val sender: String,
  val packageName: String,
  val text: String,
  val receivedAt: Long,
  val messageId: String,
) {
  fun toMap(): Map<String, Any> = mapOf(
    "channel" to channel,
    "sender" to sender,
    "packageName" to packageName,
    "text" to text,
    "receivedAt" to receivedAt.toDouble(),
    "messageId" to messageId,
  )
}

object PaymentMessageEventBus {
  private val lock = Any()
  private val pendingQueue = ArrayDeque<PaymentMessageEvent>()
  private val recentDedupeKeys = LinkedHashSet<String>()
  private val mainHandler = Handler(Looper.getMainLooper())

  @Volatile
  private var activeEmitter: ((Map<String, Any>) -> Unit)? = null

  fun setEmitter(emitter: ((Map<String, Any>) -> Unit)?) {
    synchronized(lock) {
      activeEmitter = emitter
    }
  }

  fun dispatch(event: PaymentMessageEvent) {
    val cleanText = event.text.replace(Regex("\\s+"), " ").trim()
    if (cleanText.length < 6) return

    val timeBucket = event.receivedAt / 5000L
    val dedupeKey = "${event.channel}|${event.packageName}|${cleanText.hashCode()}|$timeBucket"

    val normalized = event.copy(text = cleanText)
    var emitterToCall: ((Map<String, Any>) -> Unit)? = null

    synchronized(lock) {
      if (recentDedupeKeys.contains(dedupeKey)) {
        return
      }
      recentDedupeKeys.add(dedupeKey)
      if (recentDedupeKeys.size > 80) {
        val first = recentDedupeKeys.firstOrNull()
        if (first != null) recentDedupeKeys.remove(first)
      }

      emitterToCall = activeEmitter
      if (emitterToCall == null) {
        if (pendingQueue.size >= 30) {
          pendingQueue.removeFirstOrNull()
        }
        pendingQueue.addLast(normalized)
      }
    }

    val callback = emitterToCall
    if (callback != null) {
      mainHandler.post {
        try {
          callback(normalized.toMap())
        } catch (_: Throwable) {
          synchronized(lock) {
            if (pendingQueue.size >= 30) pendingQueue.removeFirstOrNull()
            pendingQueue.addLast(normalized)
          }
        }
      }
    }
  }

  fun drainPending(): List<Map<String, Any>> {
    synchronized(lock) {
      if (pendingQueue.isEmpty()) return emptyList()
      val items = pendingQueue.map { it.toMap() }
      pendingQueue.clear()
      return items
    }
  }
}
