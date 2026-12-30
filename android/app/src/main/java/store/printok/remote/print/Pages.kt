package store.printok.remote.print

/** Which pages of a document an order is for. The same reading of "1-3, 7" as the server that priced it. */
object Pages {
    /** Page numbers from 1, in order. A range that names no real page means all of them, as it did when it was priced. */
    fun chosen(range: String?, total: Int): List<Int> {
        val out = sortedSetOf<Int>()
        for (part in range.orEmpty().split(',').map { it.trim() }) {
            val m = Regex("""^(\d{1,7})(?:\s*-\s*(\d{1,7}))?$""").find(part) ?: continue
            val a = m.groupValues[1].toInt()
            val b = m.groupValues[2].ifEmpty { m.groupValues[1] }.toInt()
            for (p in maxOf(1, minOf(a, b))..minOf(total, maxOf(a, b))) out += p
        }
        return if (out.isEmpty()) (1..total).toList() else out.toList()
    }

    /** The same pages as spans, for printers that choose pages themselves. */
    fun spans(pages: List<Int>): List<IntRange> {
        val out = mutableListOf<IntRange>()
        for (p in pages) {
            val last = out.lastOrNull()
            if (last != null && p == last.last + 1) out[out.size - 1] = last.first..p else out += p..p
        }
        return out
    }
}
