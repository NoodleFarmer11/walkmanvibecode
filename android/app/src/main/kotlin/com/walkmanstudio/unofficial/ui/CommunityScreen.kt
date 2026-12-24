package com.walkmanstudio.unofficial.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkmanstudio.unofficial.dsp.BiquadDsp
import com.walkmanstudio.unofficial.model.PeqBand
import com.walkmanstudio.unofficial.ui.theme.WalkManColors
import kotlin.math.pow
import kotlin.math.roundToInt

@Composable
fun CommunityScreen(
    state: StudioUiState,
    vm: StudioViewModel,
    onLoadedIntoEq: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var source by remember { mutableStateOf("autoeq") }
    var wpAccount by remember { mutableStateOf("") }
    var wpPassword by remember { mutableStateOf("") }
    var wpToken by remember { mutableStateOf("") }
    var wpQuery by remember { mutableStateOf("") }
    var wpPreviewId by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        // Source Switcher
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column {
                Text("Community EQ Hub", color = WalkManColors.TextPrimary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                if (source == "autoeq" && state.aeTotalIndexed > 0) {
                    Text(
                        "${state.aeTotalIndexed} profiles${if (state.aeFromCache) " · cached" else ""}",
                        color = WalkManColors.Gold,
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                    )
                }
            }
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(WalkManColors.CardInner)
                    .border(1.dp, WalkManColors.Border, RoundedCornerShape(8.dp))
                    .padding(2.dp),
            ) {
                listOf("autoeq" to "AutoEQ", "walkplay" to "WalkPlay").forEach { (id, lbl) ->
                    val act = source == id
                    Text(
                        lbl,
                        color = if (act) Color(0xFF120F0A) else WalkManColors.TextMuted,
                        fontSize = 11.sp,
                        fontWeight = if (act) FontWeight.Bold else FontWeight.Medium,
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(if (act) WalkManColors.Gold else Color.Transparent)
                            .clickable { source = id }
                            .padding(horizontal = 10.dp, vertical = 5.dp),
                    )
                }
            }
        }

        if (source == "autoeq") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                OutlinedTextField(
                    value = state.aeQuery,
                    onValueChange = { vm.updateAeQuery(it) },
                    placeholder = { Text("Search IEM / headphone...", fontSize = 12.sp, color = WalkManColors.TextDim) },
                    singleLine = true,
                    leadingIcon = { Icon(Icons.Default.Search, null, tint = WalkManColors.TextMuted, modifier = Modifier.size(16.dp)) },
                    trailingIcon = {
                        if (state.aeQuery.isNotEmpty()) {
                            IconButton(onClick = { vm.updateAeQuery("") }) {
                                Icon(Icons.Default.Close, "Clear", tint = WalkManColors.TextMuted, modifier = Modifier.size(16.dp))
                            }
                        }
                    },
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedTextColor = WalkManColors.TextPrimary,
                        unfocusedTextColor = WalkManColors.TextPrimary,
                        focusedBorderColor = WalkManColors.Gold,
                        unfocusedBorderColor = WalkManColors.Border,
                        focusedContainerColor = WalkManColors.Input,
                        unfocusedContainerColor = WalkManColors.Input,
                    ),
                    modifier = Modifier.weight(1f),
                )
                IconButton(
                    onClick = { vm.searchAutoEq(state.aeQuery, forceRefresh = true) },
                    modifier = Modifier
                        .size(46.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(WalkManColors.Card)
                        .border(1.dp, WalkManColors.Border, RoundedCornerShape(10.dp)),
                ) {
                    if (state.aeLoading) {
                        CircularProgressIndicator(modifier = Modifier.size(16.dp), color = WalkManColors.Gold, strokeWidth = 2.dp)
                    } else {
                        Icon(Icons.Default.Refresh, "Refresh", tint = WalkManColors.Gold, modifier = Modifier.size(18.dp))
                    }
                }
            }

            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                listOf("TRN", "Moondrop Chu", "Truthear Hexa", "Blessing 3", "HD 600", "7Hz Zero").forEach { chip ->
                    Text(
                        chip,
                        color = WalkManColors.TextSecondary,
                        fontSize = 11.sp,
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(WalkManColors.Card)
                            .border(1.dp, WalkManColors.Border, RoundedCornerShape(6.dp))
                            .clickable { vm.updateAeQuery(chip) }
                            .padding(horizontal = 10.dp, vertical = 5.dp),
                    )
                }
            }

            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .clip(RoundedCornerShape(12.dp))
                    .background(WalkManColors.Card)
                    .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp)),
            ) {
                if (state.aeItems.isEmpty()) {
                    item {
                        Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                            Text(
                                if (state.aeLoading) "Loading AutoEQ catalog..." else "No matching profiles found.",
                                color = WalkManColors.TextMuted,
                                fontSize = 12.sp,
                            )
                        }
                    }
                } else {
                    items(state.aeItems, key = { it.eqUrl }) { item ->
                        val isOpen = state.aePreviewUrl == item.eqUrl
                        val cached = state.aePreviewCache[item.eqUrl]
                        Column {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { vm.toggleAutoEqPreview(item) }
                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(item.name, color = WalkManColors.TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(item.source, color = WalkManColors.TextMuted, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                IconButton(onClick = { vm.toggleAutoEqPreview(item) }, modifier = Modifier.size(30.dp)) {
                                    Icon(Icons.Default.Visibility, "Preview", tint = if (isOpen) WalkManColors.Gold else WalkManColors.TextSecondary, modifier = Modifier.size(16.dp))
                                }
                                IconButton(
                                    onClick = { vm.applyAutoEqItem(item, false); onLoadedIntoEq() },
                                    modifier = Modifier.size(30.dp),
                                ) {
                                    Icon(Icons.Default.Download, "Load", tint = WalkManColors.Gold, modifier = Modifier.size(16.dp))
                                }
                                IconButton(
                                    onClick = { vm.applyAutoEqItem(item, true) },
                                    modifier = Modifier.size(30.dp),
                                ) {
                                    Icon(Icons.Default.Save, "Save", tint = WalkManColors.TextSecondary, modifier = Modifier.size(16.dp))
                                }
                            }
                            if (isOpen) {
                                if (cached != null) {
                                    MiniCurveCard(
                                        bands = cached.bands,
                                        preampDb = cached.preampDb.roundToInt(),
                                        onLoad = { vm.applyAutoEqItem(item, false); onLoadedIntoEq() },
                                        onSave = { vm.applyAutoEqItem(item, true) },
                                    )
                                } else {
                                    Text(
                                        if (state.aePreviewLoading) "Fetching curve preview..." else "Preview unavailable",
                                        color = WalkManColors.TextMuted,
                                        fontSize = 11.sp,
                                        fontFamily = FontFamily.Monospace,
                                        modifier = Modifier.fillMaxWidth().background(WalkManColors.CardInner).padding(12.dp),
                                    )
                                }
                            }
                            HorizontalDivider(color = WalkManColors.BorderSoft, thickness = 0.8.dp)
                        }
                    }
                }
            }
        } else {
            // WalkPlay Cloud tab
            if (!state.wpAuth.signedIn) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(WalkManColors.Card)
                        .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp))
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("Sign in to WalkPlay Cloud", color = WalkManColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    OutlinedTextField(
                        value = wpAccount, onValueChange = { wpAccount = it }, singleLine = true,
                        label = { Text("Email / phone", fontSize = 11.sp) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = wpPassword, onValueChange = { wpPassword = it }, singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        label = { Text("Password", fontSize = 11.sp) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(WalkManColors.Gold)
                            .clickable { if (wpAccount.isNotBlank() && wpPassword.isNotBlank()) vm.walkPlaySignIn(wpAccount, wpPassword) }
                            .padding(vertical = 10.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(if (state.wpLoading) "Signing in..." else "Sign In", color = Color(0xFF120F0A), fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                    HorizontalDivider(color = WalkManColors.BorderSoft, modifier = Modifier.padding(vertical = 4.dp))
                    OutlinedTextField(
                        value = wpToken, onValueChange = { wpToken = it }, maxLines = 3,
                        label = { Text("Or paste browser token", fontSize = 11.sp) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(WalkManColors.CardInner)
                            .border(1.dp, WalkManColors.GoldBorder, RoundedCornerShape(8.dp))
                            .clickable { if (wpToken.isNotBlank()) vm.walkPlaySaveToken(wpToken) }
                            .padding(vertical = 9.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text("Save Token & Load EQs", color = WalkManColors.Gold, fontSize = 12.sp)
                    }
                }
            } else {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = wpQuery, onValueChange = { wpQuery = it }, singleLine = true,
                        placeholder = { Text("Filter WalkPlay EQs...", fontSize = 12.sp) },
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        "Fetch",
                        color = Color(0xFF120F0A),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(WalkManColors.Gold)
                            .clickable { vm.fetchWalkPlayCommunity(wpQuery, "popular", false) }
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                    )
                    Text(
                        "Out",
                        color = WalkManColors.Red,
                        fontSize = 11.sp,
                        modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(WalkManColors.Card)
                            .border(1.dp, WalkManColors.Border, RoundedCornerShape(8.dp))
                            .clickable { vm.walkPlaySignOut() }
                            .padding(horizontal = 10.dp, vertical = 12.dp),
                    )
                }

                LazyColumn(
                    modifier = Modifier.fillMaxWidth().weight(1f).clip(RoundedCornerShape(12.dp))
                        .background(WalkManColors.Card).border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp)),
                ) {
                    items(state.wpItems, key = { it.id }) { e ->
                        val isOpen = wpPreviewId == e.id
                        Column {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text(e.title, color = WalkManColors.TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                                    Text("${e.author} · Preamp ${e.preampDb} dB · ${e.likes} likes", color = WalkManColors.TextMuted, fontSize = 10.sp, fontFamily = FontFamily.Monospace)
                                }
                                IconButton(onClick = { wpPreviewId = if (isOpen) null else e.id }, modifier = Modifier.size(30.dp)) {
                                    Icon(Icons.Default.Visibility, "Preview", tint = if (isOpen) WalkManColors.Gold else WalkManColors.TextSecondary, modifier = Modifier.size(16.dp))
                                }
                                IconButton(
                                    onClick = {
                                        vm.loadPreset(com.walkmanstudio.unofficial.model.Preset("", e.title, "WalkPlay Cloud", emptyList(), e.notes, false, null, e.preampDb, e.bands))
                                        onLoadedIntoEq()
                                    },
                                    modifier = Modifier.size(30.dp),
                                ) {
                                    Icon(Icons.Default.Download, "Load", tint = WalkManColors.Gold, modifier = Modifier.size(16.dp))
                                }
                            }
                            if (isOpen) {
                                MiniCurveCard(
                                    bands = e.bands,
                                    preampDb = e.preampDb,
                                    onLoad = {
                                        vm.loadPreset(com.walkmanstudio.unofficial.model.Preset("", e.title, "WalkPlay Cloud", emptyList(), e.notes, false, null, e.preampDb, e.bands))
                                        onLoadedIntoEq()
                                    },
                                    onSave = { vm.saveCustomPreset(e.title, "WalkPlay Cloud", e.bands, e.preampDb, e.notes) },
                                )
                            }
                            HorizontalDivider(color = WalkManColors.BorderSoft, thickness = 0.8.dp)
                        }
                    }
                }
            }
        }
    }
}

/** Feature #1: Inline Mini EQ Curve Preview drawer */
@Composable
private fun MiniCurveCard(
    bands: List<PeqBand>,
    preampDb: Int,
    onLoad: () -> Unit,
    onSave: () -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxWidth().background(WalkManColors.CardInner).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Preamp $preampDb dB · ${bands.count { it.enabled }} bands", color = WalkManColors.Gold, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Save", color = WalkManColors.TextSecondary, fontSize = 11.sp,
                    modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(WalkManColors.Card).border(1.dp, WalkManColors.Border, RoundedCornerShape(5.dp)).clickable { onSave() }.padding(horizontal = 8.dp, vertical = 4.dp))
                Text("Load EQ", color = Color(0xFF120F0A), fontSize = 11.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(WalkManColors.Gold).clickable { onLoad() }.padding(horizontal = 10.dp, vertical = 4.dp))
            }
        }
        Canvas(modifier = Modifier.fillMaxWidth().height(64.dp).clip(RoundedCornerShape(6.dp)).background(Color(0xFF0E0B07))) {
            val w = size.width; val h = size.height
            drawLine(Color(0xFF3A3022), Offset(0f, h / 2f), Offset(w, h / 2f), strokeWidth = 1.5f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(6f, 6f)))
            val path = Path()
            for (i in 0..64) {
                val x = (i / 64f) * w
                val f = 20.0 * 1000.0.pow(i / 64.0)
                val db = BiquadDsp.totalMagnitudeDb(bands, preampDb.toDouble(), f).coerceIn(-12.0, 12.0)
                val y = (((12.0 - db) / 24.0) * h).toFloat()
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            drawPath(path, WalkManColors.Gold, style = Stroke(width = 3f))
        }
    }
}
