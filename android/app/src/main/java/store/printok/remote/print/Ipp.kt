package store.printok.remote.print

import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.InputStream

/**
 * The Internet Printing Protocol, as much of it as printing needs (RFC 8010 and
 * 8011). Every AirPrint, Mopria and IPP Everywhere printer speaks it, which is
 * nearly every Wi-Fi printer sold in the last ten years, and none of them needs
 * a driver for it.
 *
 * No Android in this package, so all of it is tested on a computer against a
 * simulated printer.
 */
class Ipp(val code: Int, val id: Int = 1) {
    class Attribute(val name: String, val values: List<Any>)

    val groups = mutableListOf<Pair<Int, MutableList<Attribute>>>()

    fun group(tag: Int): Ipp { groups += tag to mutableListOf(); return this }

    private val tags = HashMap<Attribute, Int>()
    fun add(tag: Int, name: String, vararg values: Any): Ipp {
        val a = Attribute(name, values.toList())
        tags[a] = tag
        groups.last().second += a
        return this
    }

    /** The same attribute in another request, tag and all. */
    fun copy(a: Attribute, from: Ipp) { add(from.tags.getValue(a), a.name, *a.values.toTypedArray()) }

    operator fun get(name: String): List<Any> = groups.flatMap { it.second }.firstOrNull { it.name == name }?.values ?: emptyList()
    fun text(name: String): String? = get(name).firstOrNull()?.toString()
    fun texts(name: String): List<String> = get(name).map { it.toString() }
    fun number(name: String): Int? = get(name).firstOrNull() as? Int

    val ok get() = code < 0x0100

    fun bytes(): ByteArray {
        val out = ByteArrayOutputStream()
        val d = DataOutputStream(out)
        d.writeShort(0x0200)
        d.writeShort(code)
        d.writeInt(id)
        for ((tag, attributes) in groups) {
            d.writeByte(tag)
            for (a in attributes) a.values.forEachIndexed { i, v ->
                d.writeByte(tags.getValue(a))
                val name = if (i == 0) a.name.toByteArray() else ByteArray(0)
                d.writeShort(name.size); d.write(name)
                when (v) {
                    is Int -> { d.writeShort(4); d.writeInt(v) }
                    is Boolean -> { d.writeShort(1); d.writeByte(if (v) 1 else 0) }
                    is Resolution -> { d.writeShort(9); d.writeInt(v.x); d.writeInt(v.y); d.writeByte(3) }
                    is IntRange -> { d.writeShort(8); d.writeInt(v.first); d.writeInt(v.last) }
                    else -> { val b = v.toString().toByteArray(); d.writeShort(b.size); d.write(b) }
                }
            }
        }
        d.writeByte(END)
        return out.toByteArray()
    }

    companion object {
        const val OPERATION = 1; const val JOB = 2; const val END = 3; const val PRINTER = 4
        const val INTEGER = 0x21; const val RESOLUTION = 0x32; const val RANGE = 0x33
        const val NAME = 0x42; const val KEYWORD = 0x44; const val URI = 0x45; const val CHARSET = 0x47; const val LANGUAGE = 0x48; const val MIME = 0x49

        const val PRINT_JOB = 0x0002; const val VALIDATE_JOB = 0x0004; const val CANCEL_JOB = 0x0008
        const val GET_JOB = 0x0009; const val GET_PRINTER = 0x000B

        fun request(operation: Int, printerUri: String): Ipp = Ipp(operation).group(OPERATION)
            .add(CHARSET, "attributes-charset", "utf-8")
            .add(LANGUAGE, "attributes-natural-language", "en")
            .add(URI, "printer-uri", printerUri)

        /** Reads an answer. Nested collections are stepped over: nothing here needs them. */
        fun read(input: InputStream): Ipp {
            val d = DataInputStream(input)
            d.readUnsignedShort()
            val out = Ipp(d.readUnsignedShort(), d.readInt())
            var last: MutableList<Any>? = null
            var depth = 0
            while (true) {
                val tag = d.read()
                if (tag == END || tag < 0) return out
                if (tag < 0x10) { out.group(tag); last = null; continue }
                val name = ByteArray(d.readUnsignedShort()).also(d::readFully)
                val value = ByteArray(d.readUnsignedShort()).also(d::readFully)
                if (tag == 0x34) { depth++; if (depth == 1) { last = null }; continue }
                if (tag == 0x37) { depth--; continue }
                if (depth > 0) continue
                val v = decode(tag, value) ?: continue
                if (name.isNotEmpty()) {
                    last = mutableListOf(v)
                    if (out.groups.isEmpty()) out.group(PRINTER)
                    out.groups.last().second += Attribute(String(name), last)
                } else last?.add(v)
            }
        }

        private fun decode(tag: Int, b: ByteArray): Any? {
            val d = DataInputStream(b.inputStream())
            return when {
                tag == INTEGER || tag == 0x23 -> d.readInt()
                tag == 0x22 -> b[0].toInt() != 0
                tag == RESOLUTION -> { val x = d.readInt(); val y = d.readInt(); if (d.read() == 4) Resolution((x * 2.54).toInt(), (y * 2.54).toInt()) else Resolution(x, y) }
                tag == RANGE -> d.readInt()..d.readInt()
                // Text and names that carry their own language: skip the language.
                tag == 0x35 || tag == 0x36 -> { ByteArray(d.readUnsignedShort()).also(d::readFully); String(ByteArray(d.readUnsignedShort()).also(d::readFully)) }
                tag >= 0x40 -> String(b)
                else -> null
            }
        }
    }
}

data class Resolution(val x: Int, val y: Int)
