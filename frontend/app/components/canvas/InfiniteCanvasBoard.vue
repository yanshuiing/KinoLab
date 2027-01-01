<template>
  <div class="ic-shell">
    <!-- Main Infinite Viewport -->
    <div
      ref="viewportRef"
      class="ic-viewport"
      :class="[`bg-${settings.bgMode}`, { 'is-panning': isPanning || tool === 'pan' || spaceHeld }]"
      :style="backdropStyle"
      @wheel.prevent="onWheel"
      @pointerdown="onCanvasPointerDown"
      @pointermove="onCanvasPointerMove"
      @pointerup="onCanvasPointerUp"
      @pointercancel="onCanvasPointerUp"
      @contextmenu.prevent="onCanvasContextMenu"
      @dblclick="onCanvasDoubleClick"
      @dragover.prevent
      @drop.prevent="onCanvasDrop"
    >
      <!-- World Layer -->
      <div class="ic-world" :style="worldStyle">
        <!-- SVG Bezier Connection Layer -->
        <svg class="ic-edges" overflow="visible">
          <defs>
            <marker id="ic-arrow-seq" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="var(--accent)" />
            </marker>
            <marker id="ic-arrow-ref" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#3f9a90" />
            </marker>
            <marker id="ic-arrow-prompt" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#5d90dc" />
            </marker>
            <marker id="ic-arrow-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="var(--text-0)" />
            </marker>
          </defs>
          <g v-for="edge in edgePaths" :key="edge.id">
            <path
              :d="edge.d"
              stroke="transparent"
              stroke-width="16"
              fill="none"
              class="ic-edge-hit"
              @pointerdown.stop
              @click.stop="selectEdge(edge.id)"
            />
            <path
              :d="edge.d"
              :stroke="selectedEdgeId === edge.id ? 'var(--text-0)' : edge.color"
              :stroke-width="selectedEdgeId === edge.id ? 3 : 2"
              :stroke-dasharray="edge.dash || undefined"
              :stroke-opacity="selectedEdgeId === edge.id ? 1 : 0.82"
              :marker-end="selectedEdgeId === edge.id ? 'url(#ic-arrow-sel)' : edge.marker"
              fill="none"
              class="ic-edge-line"
            />
            <g v-if="edge.label" :transform="`translate(${edge.mx}, ${edge.my})`">
              <rect x="-20" y="-9" width="40" height="18" rx="9" class="ic-edge-label-bg" />
              <text text-anchor="middle" dominant-baseline="central" class="ic-edge-label-text">{{ edge.label }}</text>
            </g>
          </g>

          <!-- Live Connection Draft -->
          <path
            v-if="liveConnectionPath"
            :d="liveConnectionPath"
            stroke="var(--accent)"
            stroke-width="2.2"
            stroke-dasharray="6 5"
            fill="none"
            class="ic-edge-line"
          />
        </svg>

        <!-- Magnetic Alignment Guide Lines -->
        <template v-for="(g, gi) in activeGuides" :key="gi">
          <div v-if="g.axis === 'x'" class="ic-guide ic-guide-x" :style="{ left: `${g.pos}px` }" />
          <div v-else class="ic-guide ic-guide-y" :style="{ top: `${g.pos}px` }" />
        </template>

        <!-- Nodes -->
        <CanvasNodeCard
          v-for="node in sortedNodes"
          :key="node.id"
          :node="node"
          :selected="selectedIds.includes(node.id)"
          :dragging="draggingIds.includes(node.id)"
          :is-connect-target="hoverTargetNodeId === node.id"
          @node-down="onNodePointerDown"
          @port-down="onPortPointerDown"
          @port-up="onPortPointerUp"
          @resize-start="onResizeStart"
          @contextmenu="onNodeContextMenu"
          @rename="onNodeRename"
          @preview-media="openLightbox"
        />
      </div>

      <!-- Marquee Selection Rectangle -->
      <div v-if="marqueeStyle" class="ic-marquee" :style="marqueeStyle" />

      <!-- Floating Selection Quick Toolbar above single selected node -->
      <div v-if="floatingToolbarStyle && singleSelectedNode && singleSelectedNode.type !== 'group'" class="ic-float-bar" :style="floatingToolbarStyle" @pointerdown.stop>
        <button
          v-if="singleSelectedNode.entityType === 'character' || singleSelectedNode.entityType === 'scene'"
          type="button"
          class="ic-fb-btn ic-fb-accent"
          title="AI 生成资产图片"
          :disabled="generatingNodeId === singleSelectedNode.id"
          @click="emit('generate-image', singleSelectedNode)"
        >
          <Sparkles :size="13" />
          <span>{{ generatingNodeId === singleSelectedNode.id ? '生成中' : '生图' }}</span>
        </button>
        <button
          v-if="singleSelectedNode.entityType === 'episode' || singleSelectedNode.meta?.episodeNumber"
          type="button"
          class="ic-fb-btn"
          title="前往分集工作台"
          @click="emit('open-episode', singleSelectedNode)"
        >
          <ExternalLink :size="13" />
          <span>工作台</span>
        </button>
        <button type="button" class="ic-fb-btn" title="复制 (Cmd+D)" @click="duplicateSelected">
          <Copy :size="13" />
        </button>
        <button type="button" class="ic-fb-btn" title="置顶" @click="bringToFront">
          <ArrowUpToLine :size="13" />
        </button>
        <button type="button" class="ic-fb-btn danger" title="删除 (Delete)" @click="deleteSelected">
          <Trash2 :size="13" />
        </button>
      </div>

      <!-- Bottom-Left Zoom & View Controls Dock -->
      <div class="ic-zoom-dock" @pointerdown.stop>
        <button type="button" class="ic-icon-btn" title="缩小" @click="zoomBy(0.85)"><Minus :size="14" /></button>
        <button type="button" class="ic-zoom-readout mono" title="重置为 100%" @click="resetZoom">{{ Math.round(viewport.k * 100) }}%</button>
        <button type="button" class="ic-icon-btn" title="放大" @click="zoomBy(1.18)"><Plus :size="14" /></button>
        <span class="ic-sep" />
        <button type="button" class="ic-icon-btn" title="适应全部节点 (F)" @click="fitAll"><Maximize2 :size="13" /></button>
        <button type="button" class="ic-icon-btn" :title="`切换背景：${bgModeLabel}`" @click="cycleBgMode">
          <Grid3X3 v-if="settings.bgMode === 'lines'" :size="13" />
          <CircleDot v-else-if="settings.bgMode === 'dots'" :size="13" />
          <Square v-else :size="13" />
        </button>
        <button type="button" class="ic-icon-btn" :class="{ active: settings.snapToGrid }" title="网格吸附" @click="toggleSnap">
          <Magnet :size="13" />
        </button>
        <button type="button" class="ic-icon-btn" :class="{ active: settings.showMinimap }" title="显示/隐藏小地图" @click="toggleMinimap">
          <MapIcon :size="13" />
        </button>
        <button type="button" class="ic-icon-btn" :class="{ active: showNodeSearch }" title="搜索并定位节点 (⌘K)" @click="openNodeSearch">
          <Search :size="13" />
        </button>
        <button type="button" class="ic-icon-btn" :class="{ active: showShortcuts }" title="快捷键" @click="showShortcuts = !showShortcuts">
          <Keyboard :size="13" />
        </button>
      </div>

      <!-- Interactive MiniMap -->
      <div v-if="settings.showMinimap" class="ic-minimap-wrap" @pointerdown.stop>
        <CanvasMiniMap
          :nodes="nodes"
          :selected-ids="selectedIds"
          :viewport="viewport"
          :view-width="viewSize.w"
          :view-height="viewSize.h"
          @jump="onMinimapJump"
        />
      </div>

      <!-- Bottom-Center Creation Dock -->
      <div class="ic-create-dock" @pointerdown.stop>
        <button type="button" class="ic-dock-btn" :class="{ active: tool === 'select' }" title="选择 (V)" @click="tool = 'select'">
          <MousePointer2 :size="15" />
        </button>
        <button type="button" class="ic-dock-btn" :class="{ active: tool === 'pan' }" title="抓手平移 (H / Space)" @click="tool = 'pan'">
          <Hand :size="15" />
        </button>
        <span class="ic-sep" />
        <button type="button" class="ic-dock-btn" title="添加文本节点 (T)" @click="addNodeAtCenter('text')">
          <Type :size="15" />
          <span class="ic-dock-lbl">文本</span>
        </button>
        <button type="button" class="ic-dock-btn" title="添加剧本节点" @click="addNodeAtCenter('script')">
          <FileText :size="15" />
          <span class="ic-dock-lbl">剧本</span>
        </button>
        <button type="button" class="ic-dock-btn" title="添加分镜节点 (S)" @click="addNodeAtCenter('storyboard')">
          <Clapperboard :size="15" />
          <span class="ic-dock-lbl">分镜</span>
        </button>
        <button type="button" class="ic-dock-btn" title="添加图片节点 (I)" @click="addNodeAtCenter('image')">
          <ImageIcon :size="15" />
          <span class="ic-dock-lbl">图片</span>
        </button>
        <button type="button" class="ic-dock-btn" title="添加视频节点" @click="addNodeAtCenter('video')">
          <Film :size="15" />
          <span class="ic-dock-lbl">视频</span>
        </button>
        <button type="button" class="ic-dock-btn" title="添加音频节点" @click="addNodeAtCenter('audio')">
          <Music2 :size="15" />
          <span class="ic-dock-lbl">音频</span>
        </button>
        <button type="button" class="ic-dock-btn" title="添加分组框 (G)" @click="addNodeAtCenter('group')">
          <Group :size="15" />
          <span class="ic-dock-lbl">分组</span>
        </button>
        <span class="ic-sep" />
        <button type="button" class="ic-dock-btn" title="智能从左到右排版" @click="runAutoLayout">
          <LayoutDashboard :size="15" />
          <span class="ic-dock-lbl">排版</span>
        </button>
      </div>

      <!-- Shortcuts Popover -->
      <div v-if="showShortcuts" class="ic-shortcuts" @pointerdown.stop>
        <div class="ic-sc-title">画布快捷键</div>
        <div class="ic-sc-row"><span>选择 / 平移</span><kbd>V / H</kbd></div>
        <div class="ic-sc-row"><span>临时抓手拖拽</span><kbd>Space + 拖拽</kbd></div>
        <div class="ic-sc-row"><span>缩放画布</span><kbd>滚轮</kbd></div>
        <div class="ic-sc-row"><span>适应全部 / 100%</span><kbd>F / 0</kbd></div>
        <div class="ic-sc-row"><span>新建文本 / 分镜 / 分组</span><kbd>T / S / G</kbd></div>
        <div class="ic-sc-row"><span>复制 / 删除选中</span><kbd>⌘D / Delete</kbd></div>
        <div class="ic-sc-row"><span>撤销 / 重做</span><kbd>⌘Z / ⌘⇧Z</kbd></div>
        <div class="ic-sc-row"><span>立即保存</span><kbd>⌘S</kbd></div>
      </div>

      <!-- Context Menu -->
      <div v-if="contextMenu" class="ic-ctx" :style="{ left: `${contextMenu.screenX}px`, top: `${contextMenu.screenY}px` }" @pointerdown.stop>
        <template v-if="contextMenu.node">
          <button type="button" @click="duplicateSelected(); contextMenu = null">复制节点</button>
          <button type="button" @click="bringToFront(); contextMenu = null">置于顶层</button>
          <button type="button" @click="sendToBack(); contextMenu = null">置于底层</button>
          <div class="ic-ctx-sep" />
          <button type="button" class="danger" @click="deleteSelected(); contextMenu = null">删除节点</button>
        </template>
        <template v-else>
          <button type="button" @click="addNodeAtWorld('text', contextMenu.wx, contextMenu.wy); contextMenu = null">在此添加文本</button>
          <button type="button" @click="addNodeAtWorld('storyboard', contextMenu.wx, contextMenu.wy); contextMenu = null">在此添加分镜</button>
          <button type="button" @click="addNodeAtWorld('image', contextMenu.wx, contextMenu.wy); contextMenu = null">在此添加图片</button>
          <button type="button" @click="addNodeAtWorld('video', contextMenu.wx, contextMenu.wy); contextMenu = null">在此添加视频</button>
          <button type="button" @click="addNodeAtWorld('group', contextMenu.wx, contextMenu.wy); contextMenu = null">在此添加分组</button>
          <div class="ic-ctx-sep" />
          <button type="button" @click="runAutoLayout(); contextMenu = null">智能自动排版</button>
          <button type="button" @click="fitAll(); contextMenu = null">适应全部节点</button>
        </template>
      </div>

      <!-- Quick Node Search Palette (Cmd+K) -->
      <div v-if="showNodeSearch" class="ic-search-overlay" @pointerdown.stop="showNodeSearch = false">
        <div class="ic-search-box" @pointerdown.stop>
          <div class="ic-search-input-row">
            <Search :size="15" />
            <input
              ref="searchInputRef"
              v-model="nodeSearchQuery"
              class="ic-search-input"
              placeholder="搜索节点标题、类型或内容… (Enter 跳转，Esc 关闭)"
              @keydown.esc.prevent="showNodeSearch = false"
              @keydown.enter.prevent="jumpToFirstSearchMatch"
            />
          </div>
          <div class="ic-search-list">
            <button
              v-for="item in filteredSearchNodes"
              :key="item.id"
              type="button"
              class="ic-search-item"
              @click="jumpToNode(item)"
            >
              <span class="ic-search-dot" :style="{ background: nodeTypeMeta(item.type).color }" />
              <span class="ic-search-type">{{ nodeTypeMeta(item.type).label }}</span>
              <span class="ic-search-title truncate">{{ item.title || '未命名' }}</span>
            </button>
            <div v-if="!filteredSearchNodes.length" class="ic-search-empty">没有匹配的节点</div>
          </div>
        </div>
      </div>

      <!-- Full-Screen Media Lightbox -->
      <div v-if="lightbox" class="ic-lightbox" @pointerdown.stop="lightbox = null">
        <div class="ic-lightbox-inner" @pointerdown.stop>
          <img :src="lightbox.url" :alt="lightbox.title" class="ic-lightbox-img" />
          <div class="ic-lightbox-bar">
            <span class="truncate">{{ lightbox.title }}</span>
            <button type="button" class="btn btn-sm" @click="lightbox = null">关闭</button>
          </div>
        </div>
      </div>

      <!-- Drop hint overlay -->
      <div v-if="uploadingMedia" class="ic-upload-toast">
        正在上传素材并放入画布…
      </div>

      <!-- Right Inspector Toggle Pill (when collapsed) -->
      <button v-if="!inspectorOpen" type="button" class="ic-inspector-toggle" title="展开右侧属性与资产面板" @pointerdown.stop @click="inspectorOpen = true">
        <PanelRightOpen :size="15" />
        <span>面板</span>
      </button>
    </div>

    <!-- Right Collapsible Inspector & Asset Browser Rail (nova-image-studio inspired) -->
    <aside v-if="inspectorOpen" class="ic-inspector" :style="{ width: `${inspectorWidth}px` }">
      <div class="ic-insp-resizer" title="拖拽调整面板宽度" @pointerdown.stop="startInspectorResize" />
      <div class="ic-insp-head">
        <span class="ic-insp-title">{{ inspectorTitle }}</span>
        <button type="button" class="ic-icon-btn" title="收起面板" @click="inspectorOpen = false">
          <PanelRightClose :size="15" />
        </button>
      </div>

      <div class="ic-insp-body">
        <!-- Single Selected Node Inspector -->
        <template v-if="singleSelectedNode">
          <div class="ic-field">
            <label>标题</label>
            <input :value="singleSelectedNode.title" class="input" @input="patchSelected({ title: ($event.target as HTMLInputElement).value })" />
          </div>

          <div class="ic-field-row">
            <div class="ic-field">
              <label>类型</label>
              <span class="tag">{{ nodeTypeMeta(singleSelectedNode.type).label }}</span>
            </div>
            <div class="ic-field">
              <label>尺寸</label>
              <span class="ic-mono-dim mono">{{ singleSelectedNode.width }} × {{ singleSelectedNode.height }}</span>
            </div>
          </div>

          <div v-if="singleSelectedNode.type !== 'group'" class="ic-field">
            <label>{{ singleSelectedNode.type === 'storyboard' ? '画面 / 视频提示词' : '内容 / 描述' }}</label>
            <textarea
              :value="singleSelectedNode.content || ''"
              class="textarea ic-textarea"
              rows="5"
              placeholder="输入文本、剧本对白或 AI 生成提示词…"
              @input="patchSelected({ content: ($event.target as HTMLTextAreaElement).value })"
            />
          </div>

          <!-- Upload Image / Video / Audio directly into node -->
          <div v-if="['image', 'video', 'audio', 'character', 'scene', 'prop', 'storyboard'].includes(singleSelectedNode.type)" class="ic-field">
            <label>素材文件</label>
            <div class="ic-upload-row">
              <label class="btn btn-sm ic-file-btn">
                <Upload :size="13" />
                <span>上传替换</span>
                <input type="file" hidden :accept="acceptForNode(singleSelectedNode.type)" @change="onInspectorFileUpload" />
              </label>
              <button
                v-if="singleSelectedNode.entityType === 'character' || singleSelectedNode.entityType === 'scene'"
                type="button"
                class="btn btn-sm btn-primary"
                :disabled="generatingNodeId === singleSelectedNode.id"
                @click="emit('generate-image', singleSelectedNode)"
              >
                <Sparkles :size="13" />
                <span>{{ generatingNodeId === singleSelectedNode.id ? '生成中…' : 'AI 生图' }}</span>
              </button>
            </div>
          </div>

          <!-- Storyboard metadata -->
          <template v-if="singleSelectedNode.type === 'storyboard'">
            <div class="ic-field-row">
              <div class="ic-field">
                <label>景别</label>
                <input :value="singleSelectedNode.meta?.shotType || ''" class="input" placeholder="特写 / 中景" @input="patchSelectedMeta({ shotType: ($event.target as HTMLInputElement).value })" />
              </div>
              <div class="ic-field">
                <label>时长 (s)</label>
                <input type="number" min="0" :value="singleSelectedNode.meta?.duration || 0" class="input mono" @input="patchSelectedMeta({ duration: Number(($event.target as HTMLInputElement).value) || 0 })" />
              </div>
            </div>
            <div class="ic-field-row">
              <div class="ic-field">
                <label>角度</label>
                <input :value="singleSelectedNode.meta?.angle || ''" class="input" placeholder="平视 / 俯拍" @input="patchSelectedMeta({ angle: ($event.target as HTMLInputElement).value })" />
              </div>
              <div class="ic-field">
                <label>运镜</label>
                <input :value="singleSelectedNode.meta?.movement || ''" class="input" placeholder="推镜 / 跟拍" @input="patchSelectedMeta({ movement: ($event.target as HTMLInputElement).value })" />
              </div>
            </div>
          </template>

          <div class="ic-insp-actions">
            <button
              v-if="selectedVideoUrl"
              type="button"
              class="btn btn-sm w-full"
              :disabled="inspectingVideo"
              title="使用 ffprobe/ffmpeg 量取规格并提取首帧、10% 构图网格、2fps 4×3 拼图到画布"
              @click="inspectSelectedVideo"
            >
              <Grid3X3 :size="13" />
              <span>{{ inspectingVideo ? '拆解中…' : '拆解参考视频（网格/拼图）' }}</span>
            </button>
            <button v-if="singleSelectedNode.meta?.episodeNumber" type="button" class="btn btn-sm w-full" @click="emit('open-episode', singleSelectedNode)">
              <ExternalLink :size="13" />
              <span>打开分集工作台</span>
            </button>
            <button type="button" class="btn btn-sm btn-danger w-full" @click="deleteSelected">
              <Trash2 :size="13" />
              <span>删除此节点</span>
            </button>
          </div>
        </template>

        <!-- Multi-Selection Summary -->
        <template v-else-if="selectedIds.length > 1">
          <p class="ic-hint">已选中 <b>{{ selectedIds.length }}</b> 个节点。可直接拖拽移动、对齐或批量操作：</p>
          <div class="ic-align-grid">
            <button type="button" class="ic-align-btn" title="左对齐" @click="applyAlign('left')">左对齐</button>
            <button type="button" class="ic-align-btn" title="水平居中" @click="applyAlign('centerX')">横居中</button>
            <button type="button" class="ic-align-btn" title="右对齐" @click="applyAlign('right')">右对齐</button>
            <button type="button" class="ic-align-btn" title="顶对齐" @click="applyAlign('top')">顶对齐</button>
            <button type="button" class="ic-align-btn" title="垂直居中" @click="applyAlign('centerY')">纵居中</button>
            <button type="button" class="ic-align-btn" title="底对齐" @click="applyAlign('bottom')">底对齐</button>
            <button v-if="selectedIds.length >= 3" type="button" class="ic-align-btn" @click="applyAlign('distX')">水平等距</button>
            <button v-if="selectedIds.length >= 3" type="button" class="ic-align-btn" @click="applyAlign('distY')">垂直等距</button>
          </div>
          <div class="ic-insp-actions">
            <button
              v-if="selectedImageUrls.length >= 2 && selectedImageUrls.length <= 4"
              type="button"
              class="btn btn-sm btn-primary w-full"
              :disabled="buildingSheet"
              title="借鉴写真馆质检流程：把 2–4 张图拼成 2×2 对比表，方便检查人脸/手指/穿帮"
              @click="buildContactSheetFromSelected"
            >
              <Grid3X3 :size="13" />
              <span>{{ buildingSheet ? '拼图中…' : `生成 2×2 质检拼图 (${selectedImageUrls.length}张)` }}</span>
            </button>
            <button type="button" class="btn btn-sm w-full" @click="duplicateSelected">
              <Copy :size="13" />
              <span>复制选中节点</span>
            </button>
            <button type="button" class="btn btn-sm btn-danger w-full" @click="deleteSelected">
              <Trash2 :size="13" />
              <span>删除选中节点</span>
            </button>
          </div>
        </template>

        <!-- Selected Edge Inspector -->
        <template v-else-if="selectedEdge">
          <div class="ic-field">
            <label>连线类型</label>
            <div class="ic-edge-kinds">
              <button
                v-for="k in (['sequence', 'reference', 'prompt'] as const)"
                :key="k"
                type="button"
                class="ic-kind-btn"
                :class="{ active: (selectedEdge.kind || 'sequence') === k }"
                @click="updateEdgeKind(selectedEdge.id, k)"
              >
                <span class="ic-kind-dot" :style="{ background: edgeKindMeta(k).color }" />
                {{ edgeKindMeta(k).label }}
              </button>
            </div>
          </div>
          <div class="ic-field">
            <label>标签</label>
            <input :value="selectedEdge.label || ''" class="input" placeholder="如：参考 / 改编 / 合成" @input="updateEdgeLabel(selectedEdge.id, ($event.target as HTMLInputElement).value)" />
          </div>
          <button type="button" class="btn btn-sm btn-danger w-full mt-2" @click="deleteSelected">
            <Trash2 :size="13" />
            <span>断开连线</span>
          </button>
        </template>

        <!-- Empty Selection: Drama Assets Browser & Stats -->
        <template v-else>
          <div class="ic-stats-grid">
            <div class="ic-stat"><b>{{ nodes.length }}</b><span>节点</span></div>
            <div class="ic-stat"><b>{{ edges.length }}</b><span>连线</span></div>
            <div class="ic-stat"><b>{{ storyboardCount }}</b><span>分镜</span></div>
          </div>

          <div v-if="dramaAssets && (dramaAssets.characters.length || dramaAssets.scenes.length || dramaAssets.props.length)" class="ic-asset-browser">
            <div class="ic-ab-head">剧目资产（点击加入画布）</div>

            <div v-if="dramaAssets.characters.length" class="ic-ab-group">
              <div class="ic-ab-label">角色 ({{ dramaAssets.characters.length }})</div>
              <button v-for="ch in dramaAssets.characters" :key="`c-${ch.id}`" type="button" class="ic-ab-item" @click="spawnDramaAsset('character', ch)">
                <img v-if="ch.image_url || ch.imageUrl" :src="normalizeMedia(ch.image_url || ch.imageUrl)" class="ic-ab-thumb" />
                <span v-else class="ic-ab-thumb ic-ab-ph"><User :size="12" /></span>
                <span class="truncate">{{ ch.name }}</span>
              </button>
            </div>

            <div v-if="dramaAssets.scenes.length" class="ic-ab-group">
              <div class="ic-ab-label">场景 ({{ dramaAssets.scenes.length }})</div>
              <button v-for="sc in dramaAssets.scenes" :key="`s-${sc.id}`" type="button" class="ic-ab-item" @click="spawnDramaAsset('scene', sc)">
                <img v-if="sc.image_url || sc.imageUrl" :src="normalizeMedia(sc.image_url || sc.imageUrl)" class="ic-ab-thumb" />
                <span v-else class="ic-ab-thumb ic-ab-ph"><MapPin :size="12" /></span>
                <span class="truncate">{{ sc.location }}</span>
              </button>
            </div>

            <div v-if="dramaAssets.props.length" class="ic-ab-group">
              <div class="ic-ab-label">道具 ({{ dramaAssets.props.length }})</div>
              <button v-for="pr in dramaAssets.props" :key="`p-${pr.id}`" type="button" class="ic-ab-item" @click="spawnDramaAsset('prop', pr)">
                <img v-if="pr.image_url || pr.imageUrl" :src="normalizeMedia(pr.image_url || pr.imageUrl)" class="ic-ab-thumb" />
                <span v-else class="ic-ab-thumb ic-ab-ph"><Box :size="12" /></span>
                <span class="truncate">{{ pr.name }}</span>
              </button>
            </div>
          </div>

          <p v-else class="ic-hint mt-2">
            提示：从节点右侧圆点拖拽连线；双击画布空白处快速新建；按 <b>⌘K</b> 搜索跳转；直接粘贴或拖入图片/视频/音频即可创建节点。
          </p>
          <button type="button" class="btn btn-sm w-full mt-2" @click="exportCanvasJson">
            <Download :size="13" />
            <span>导出画布 JSON</span>
          </button>
        </template>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowUpToLine,
  Box,
  CircleDot,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Grid3X3,
  Group,
  Hand,
  Image as ImageIcon,
  Keyboard,
  LayoutDashboard,
  Magnet,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minus,
  MousePointer2,
  Music2,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  Type,
  Upload,
  User,
} from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { toastError } from '~/composables/useToast'
import { mediaToolsAPI, uploadAPI } from '~/composables/useApi'
import CanvasNodeCard from './CanvasNodeCard.vue'
import CanvasMiniMap from './CanvasMiniMap.vue'
import type { CanvasEdge, CanvasEdgeKind, CanvasNode, CanvasNodeType, CanvasSettings, CanvasToolMode, CanvasViewport } from './types'
import {
  type AlignMode,
  type SnapGuide,
  alignNodes,
  autoLayoutNodes,
  computeSnapGuides,
  findChildrenInGroup,
  buildBezierPath,
  clamp,
  computeFitViewport,
  edgeAnchorPair,
  edgeKindMeta,
  GRID_SIZE,
  nodeTypeMeta,
  normalizeMedia,
  screenToWorld,
  snapVal,
  uid,
} from './canvas-utils'

const props = defineProps<{
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  viewport: CanvasViewport
  settings: CanvasSettings
  dramaAssets?: { characters: any[]; scenes: any[]; props: any[] } | null
  generatingNodeId?: string | null
}>()

const emit = defineEmits<{
  (e: 'update:nodes', nodes: CanvasNode[]): void
  (e: 'update:edges', edges: CanvasEdge[]): void
  (e: 'update:viewport', vp: CanvasViewport): void
  (e: 'update:settings', s: CanvasSettings): void
  (e: 'save-now'): void
  (e: 'generate-image', node: CanvasNode): void
  (e: 'open-episode', node: CanvasNode): void
}>()

const viewportRef = ref<HTMLElement | null>(null)
const viewSize = ref({ w: 1200, h: 720 })
const tool = ref<CanvasToolMode>('select')
const spaceHeld = ref(false)
const isPanning = ref(false)
const selectedIds = ref<string[]>([])
const selectedEdgeId = ref<string | null>(null)
const draggingIds = ref<string[]>([])
const inspectorOpen = ref(true)
const showShortcuts = ref(false)
const showNodeSearch = ref(false)
const nodeSearchQuery = ref('')
const searchInputRef = ref<HTMLInputElement | null>(null)
const lightbox = ref<{ url: string; title: string } | null>(null)
const activeGuides = ref<SnapGuide[]>([])
const inspectorWidth = ref(288)
const uploadingMedia = ref(false)
const inspectingVideo = ref(false)
const buildingSheet = ref(false)
const contextMenu = ref<{ screenX: number; screenY: number; wx: number; wy: number; node?: CanvasNode } | null>(null)

// Undo / Redo history
const undoStack = ref<Array<{ nodes: CanvasNode[]; edges: CanvasEdge[] }>>([])
const redoStack = ref<Array<{ nodes: CanvasNode[]; edges: CanvasEdge[] }>>([])

function pushHistory() {
  undoStack.value.push({
    nodes: JSON.parse(JSON.stringify(props.nodes)),
    edges: JSON.parse(JSON.stringify(props.edges)),
  })
  if (undoStack.value.length > 40) undoStack.value.shift()
  redoStack.value = []
}

function undo() {
  const prev = undoStack.value.pop()
  if (!prev) return
  redoStack.value.push({
    nodes: JSON.parse(JSON.stringify(props.nodes)),
    edges: JSON.parse(JSON.stringify(props.edges)),
  })
  emit('update:nodes', prev.nodes)
  emit('update:edges', prev.edges)
}

function redo() {
  const next = redoStack.value.pop()
  if (!next) return
  undoStack.value.push({
    nodes: JSON.parse(JSON.stringify(props.nodes)),
    edges: JSON.parse(JSON.stringify(props.edges)),
  })
  emit('update:nodes', next.nodes)
  emit('update:edges', next.edges)
}

// Active drag / marquee / connect / resize states
let panOrigin: { cx: number; cy: number; vx: number; vy: number } | null = null
let nodeDragOrigin: { wx: number; wy: number; starts: Record<string, { x: number; y: number }>; moved: boolean } | null = null
let marqueeOrigin: { sx: number; sy: number; cx: number; cy: number } | null = null
const marqueeTick = ref(0)
let resizeState: { id: string; startX: number; startY: number; origW: number; origH: number; pushed: boolean } | null = null
const connectDraft = ref<{ fromId: string; side: 'source' | 'target'; wx: number; wy: number } | null>(null)
const hoverTargetNodeId = ref<string | null>(null)

const sortedNodes = computed(() =>
  [...props.nodes].sort((a, b) => {
    if (a.type === 'group' && b.type !== 'group') return -1
    if (a.type !== 'group' && b.type === 'group') return 1
    return (a.zIndex ?? 1) - (b.zIndex ?? 1)
  }),
)

const nodeMap = computed(() => new Map(props.nodes.map(n => [n.id, n])))

const edgePaths = computed(() => {
  const out: Array<{ id: string; d: string; color: string; dash: string; marker: string; label?: string; mx: number; my: number }> = []
  for (const e of props.edges) {
    const from = nodeMap.value.get(e.source)
    const to = nodeMap.value.get(e.target)
    if (!from || !to) continue
    const a = edgeAnchorPair(from, to)
    const m = edgeKindMeta(e.kind)
    const marker = e.kind === 'reference' ? 'url(#ic-arrow-ref)' : e.kind === 'prompt' ? 'url(#ic-arrow-prompt)' : 'url(#ic-arrow-seq)'
    out.push({ id: e.id, d: buildBezierPath(a.sx, a.sy, a.ex, a.ey), color: m.color, dash: m.dash, marker, label: e.label, mx: a.mx, my: a.my })
  }
  return out
})

const liveConnectionPath = computed(() => {
  if (!connectDraft.value) return ''
  const node = nodeMap.value.get(connectDraft.value.fromId)
  if (!node) return ''
  const sx = connectDraft.value.side === 'source' ? node.x + node.width : connectDraft.value.wx
  const sy = connectDraft.value.side === 'source' ? node.y + node.height / 2 : connectDraft.value.wy
  const ex = connectDraft.value.side === 'source' ? connectDraft.value.wx : node.x
  const ey = connectDraft.value.side === 'source' ? connectDraft.value.wy : node.y + node.height / 2
  return buildBezierPath(sx, sy, ex, ey)
})

const worldStyle = computed(() => ({
  transform: `translate3d(${props.viewport.x}px, ${props.viewport.y}px, 0) scale(${props.viewport.k})`,
}))

const backdropStyle = computed(() => {
  const step = Math.max(12, Math.round(28 * props.viewport.k))
  const ox = ((props.viewport.x % step) + step) % step
  const oy = ((props.viewport.y % step) + step) % step
  if (props.settings.bgMode === 'blank') return {}
  return {
    backgroundSize: `${step}px ${step}px`,
    backgroundPosition: `${ox}px ${oy}px`,
  }
})

const bgModeLabel = computed(() => {
  if (props.settings.bgMode === 'dots') return '点阵'
  if (props.settings.bgMode === 'lines') return '网格'
  return '空白'
})

const singleSelectedNode = computed(() => {
  if (selectedIds.value.length !== 1) return null
  return nodeMap.value.get(selectedIds.value[0]!) || null
})

const selectedEdge = computed(() =>
  selectedEdgeId.value ? props.edges.find(e => e.id === selectedEdgeId.value) || null : null,
)

const storyboardCount = computed(() => props.nodes.filter(n => n.type === 'storyboard').length)

const selectedVideoUrl = computed(() => {
  const n = singleSelectedNode.value
  if (!n) return ''
  if (n.type === 'video' && n.mediaUrl) return n.mediaUrl
  if (n.type === 'storyboard' && n.meta?.videoUrl) return String(n.meta.videoUrl)
  return ''
})

const selectedImageUrls = computed(() =>
  props.nodes
    .filter(n => selectedIds.value.includes(n.id))
    .map(n => n.thumbnail || (n.type === 'image' || n.type === 'character' || n.type === 'scene' || n.type === 'prop' ? n.mediaUrl : ''))
    .filter((u): u is string => Boolean(u && u.includes('/static/')))
    .slice(0, 4),
)

const inspectorTitle = computed(() => {
  if (singleSelectedNode.value) return nodeTypeMeta(singleSelectedNode.value.type).label + '属性'
  if (selectedIds.value.length > 1) return `已选 ${selectedIds.value.length} 项`
  if (selectedEdge.value) return '连线属性'
  return '画布与资产'
})

const floatingToolbarStyle = computed(() => {
  const n = singleSelectedNode.value
  if (!n) return null
  const left = props.viewport.x + (n.x + n.width / 2) * props.viewport.k
  const top = props.viewport.y + n.y * props.viewport.k - 12
  return { left: `${left}px`, top: `${Math.max(14, top)}px` }
})

const marqueeStyle = computed(() => {
  void marqueeTick.value
  if (!marqueeOrigin) return null
  const x = Math.min(marqueeOrigin.sx, marqueeOrigin.cx)
  const y = Math.min(marqueeOrigin.sy, marqueeOrigin.cy)
  const w = Math.abs(marqueeOrigin.cx - marqueeOrigin.sx)
  const h = Math.abs(marqueeOrigin.cy - marqueeOrigin.sy)
  if (w < 4 && h < 4) return null
  return { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }
})

function updateViewport(vp: CanvasViewport) {
  emit('update:viewport', {
    x: vp.x,
    y: vp.y,
    k: clamp(vp.k, 0.15, 3),
  })
}

function zoomAtScreen(clientX: number, clientY: number, factor: number) {
  const rect = viewportRef.value?.getBoundingClientRect()
  if (!rect) return
  const nextK = clamp(props.viewport.k * factor, 0.15, 3)
  const sx = clientX - rect.left
  const sy = clientY - rect.top
  const wx = (sx - props.viewport.x) / props.viewport.k
  const wy = (sy - props.viewport.y) / props.viewport.k
  updateViewport({ x: sx - wx * nextK, y: sy - wy * nextK, k: nextK })
}

function zoomBy(factor: number) {
  const rect = viewportRef.value?.getBoundingClientRect()
  if (!rect) return
  zoomAtScreen(rect.left + rect.width / 2, rect.top + rect.height / 2, factor)
}

function resetZoom() {
  const rect = viewportRef.value?.getBoundingClientRect()
  if (!rect) return
  zoomAtScreen(rect.left + rect.width / 2, rect.top + rect.height / 2, 1 / props.viewport.k)
}

function fitAll() {
  updateViewport(computeFitViewport(props.nodes, viewSize.value.w, viewSize.value.h, 72))
}

function cycleBgMode() {
  const order: CanvasSettings['bgMode'][] = ['dots', 'lines', 'blank']
  const next = order[(order.indexOf(props.settings.bgMode) + 1) % order.length]!
  emit('update:settings', { ...props.settings, bgMode: next })
}
function toggleSnap() {
  emit('update:settings', { ...props.settings, snapToGrid: !props.settings.snapToGrid })
}
function toggleMinimap() {
  emit('update:settings', { ...props.settings, showMinimap: !props.settings.showMinimap })
}
function onMinimapJump(vp: CanvasViewport) {
  updateViewport(vp)
}

function onWheel(e: WheelEvent) {
  // Pinch/ctrl+wheel or regular wheel zooms centered on cursor; shift+wheel pans horizontally
  const factor = Math.pow(1.0016, -e.deltaY)
  if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) < 1) {
    zoomAtScreen(e.clientX, e.clientY, clamp(factor, 0.78, 1.28))
  } else {
    updateViewport({ x: props.viewport.x - e.deltaX, y: props.viewport.y - e.deltaY, k: props.viewport.k })
  }
}

function onCanvasPointerDown(e: PointerEvent) {
  contextMenu.value = null
  showShortcuts.value = false
  const rect = viewportRef.value?.getBoundingClientRect()
  if (!rect) return
  if (e.button === 1 || tool.value === 'pan' || spaceHeld.value) {
    isPanning.value = true
    panOrigin = { cx: e.clientX, cy: e.clientY, vx: props.viewport.x, vy: props.viewport.y }
    viewportRef.value?.setPointerCapture(e.pointerId)
    return
  }
  if (e.button === 0) {
    selectedIds.value = []
    selectedEdgeId.value = null
    marqueeOrigin = { sx: e.clientX - rect.left, sy: e.clientY - rect.top, cx: e.clientX - rect.left, cy: e.clientY - rect.top }
    marqueeTick.value++
    viewportRef.value?.setPointerCapture(e.pointerId)
  }
}

function onNodePointerDown(e: PointerEvent, node: CanvasNode) {
  contextMenu.value = null
  if (tool.value === 'pan' || spaceHeld.value || e.button === 1) {
    onCanvasPointerDown(e)
    return
  }
  const rect = viewportRef.value?.getBoundingClientRect()
  if (!rect) return
  selectedEdgeId.value = null
  if (e.shiftKey || e.metaKey || e.ctrlKey) {
    selectedIds.value = selectedIds.value.includes(node.id)
      ? selectedIds.value.filter(id => id !== node.id)
      : [...selectedIds.value, node.id]
  } else if (!selectedIds.value.includes(node.id)) {
    selectedIds.value = [node.id]
  }

  const world = screenToWorld(e.clientX, e.clientY, rect, props.viewport)
  const moveIdSet = new Set(selectedIds.value)
  for (const id of selectedIds.value) {
    const target = nodeMap.value.get(id)
    if (target && target.type === 'group') {
      for (const childId of findChildrenInGroup(target, props.nodes)) moveIdSet.add(childId)
    }
  }
  const starts: Record<string, { x: number; y: number }> = {}
  for (const id of moveIdSet) {
    const target = nodeMap.value.get(id)
    if (target) starts[id] = { x: target.x, y: target.y }
  }
  draggingIds.value = [...moveIdSet]
  nodeDragOrigin = { wx: world.x, wy: world.y, starts, moved: false }
  viewportRef.value?.setPointerCapture(e.pointerId)
}

function onPortPointerDown(e: PointerEvent, node: CanvasNode, side: 'source' | 'target') {
  const rect = viewportRef.value?.getBoundingClientRect()
  if (!rect) return
  const w = screenToWorld(e.clientX, e.clientY, rect, props.viewport)
  connectDraft.value = { fromId: node.id, side, wx: w.x, wy: w.y }
  viewportRef.value?.setPointerCapture(e.pointerId)
}

function onPortPointerUp(e: PointerEvent, node: CanvasNode, side: 'source' | 'target') {
  if (!connectDraft.value) return
  const draft = connectDraft.value
  connectDraft.value = null
  hoverTargetNodeId.value = null
  if (draft.fromId === node.id) return
  const source = draft.side === 'source' ? draft.fromId : node.id
  const target = draft.side === 'source' ? node.id : draft.fromId
  createEdge(source, target)
}

function createEdge(source: string, target: string) {
  if (source === target) return
  if (props.edges.some(e => e.source === source && e.target === target)) return
  const srcNode = nodeMap.value.get(source)
  const kind: CanvasEdgeKind = srcNode && ['character', 'scene', 'prop'].includes(srcNode.type)
    ? 'reference'
    : srcNode && ['script', 'text'].includes(srcNode.type)
      ? 'prompt'
      : 'sequence'
  pushHistory()
  emit('update:edges', [...props.edges, { id: uid('e'), source, target, kind }])
}

function onResizeStart(e: PointerEvent, node: CanvasNode) {
  resizeState = { id: node.id, startX: e.clientX, startY: e.clientY, origW: node.width, origH: node.height, pushed: false }
  viewportRef.value?.setPointerCapture(e.pointerId)
}

function onCanvasPointerMove(e: PointerEvent) {
  const rect = viewportRef.value?.getBoundingClientRect()
  if (!rect) return

  if (isPanning.value && panOrigin) {
    updateViewport({
      x: panOrigin.vx + (e.clientX - panOrigin.cx),
      y: panOrigin.vy + (e.clientY - panOrigin.cy),
      k: props.viewport.k,
    })
    return
  }

  if (connectDraft.value) {
    const w = screenToWorld(e.clientX, e.clientY, rect, props.viewport)
    connectDraft.value = { ...connectDraft.value, wx: w.x, wy: w.y }
    const hit = props.nodes.find(n =>
      n.id !== connectDraft.value!.fromId &&
      n.type !== 'group' &&
      w.x >= n.x - 16 && w.x <= n.x + n.width + 16 &&
      w.y >= n.y - 12 && w.y <= n.y + n.height + 12,
    )
    hoverTargetNodeId.value = hit?.id || null
    return
  }

  if (resizeState) {
    if (!resizeState.pushed) {
      pushHistory()
      resizeState.pushed = true
    }
    const dx = (e.clientX - resizeState.startX) / props.viewport.k
    const dy = (e.clientY - resizeState.startY) / props.viewport.k
    const nw = Math.max(160, Math.round(resizeState.origW + dx))
    const nh = Math.max(88, Math.round(resizeState.origH + dy))
    emit('update:nodes', props.nodes.map(n => n.id === resizeState!.id ? { ...n, width: nw, height: nh } : n))
    return
  }

  if (nodeDragOrigin) {
    const w = screenToWorld(e.clientX, e.clientY, rect, props.viewport)
    const dx = w.x - nodeDragOrigin.wx
    const dy = w.y - nodeDragOrigin.wy
    if (!nodeDragOrigin.moved && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
      pushHistory()
      nodeDragOrigin.moved = true
    }
    if (nodeDragOrigin.moved) {
      const snap = props.settings.snapToGrid
      const dragKeys = Object.keys(nodeDragOrigin.starts)
      let guideDx = dx
      let guideDy = dy
      if (dragKeys.length === 1) {
        const onlyId = dragKeys[0]!
        const onlyNode = nodeMap.value.get(onlyId)
        const onlyStart = nodeDragOrigin.starts[onlyId]
        if (onlyNode && onlyStart && onlyNode.type !== 'group') {
          const others = props.nodes.filter(o => o.id !== onlyId && o.type !== 'group')
          const res = computeSnapGuides(onlyStart.x + dx, onlyStart.y + dy, onlyNode.width, onlyNode.height, others, 8)
          activeGuides.value = res.guides
          guideDx = res.x - onlyStart.x
          guideDy = res.y - onlyStart.y
        } else {
          activeGuides.value = []
        }
      } else {
        activeGuides.value = []
      }
      emit('update:nodes', props.nodes.map((n) => {
        const start = nodeDragOrigin?.starts[n.id]
        if (!start) return n
        return {
          ...n,
          x: dragKeys.length === 1 && activeGuides.value.some(g => g.axis === 'x') ? Math.round(start.x + guideDx) : snapVal(start.x + dx, snap, GRID_SIZE),
          y: dragKeys.length === 1 && activeGuides.value.some(g => g.axis === 'y') ? Math.round(start.y + guideDy) : snapVal(start.y + dy, snap, GRID_SIZE),
        }
      }))
    }
    return
  }

  if (marqueeOrigin) {
    marqueeOrigin.cx = e.clientX - rect.left
    marqueeOrigin.cy = e.clientY - rect.top
    marqueeTick.value++
  }
}

function onCanvasPointerUp(e: PointerEvent) {
  if (connectDraft.value && hoverTargetNodeId.value) {
    const targetId = hoverTargetNodeId.value
    const fromId = connectDraft.value.fromId
    const source = connectDraft.value.side === 'source' ? fromId : targetId
    const target = connectDraft.value.side === 'source' ? targetId : fromId
    createEdge(source, target)
  }
  if (marqueeOrigin) {
    const rect = viewportRef.value?.getBoundingClientRect()
    if (rect) {
      const x1 = Math.min(marqueeOrigin.sx, marqueeOrigin.cx)
      const y1 = Math.min(marqueeOrigin.sy, marqueeOrigin.cy)
      const x2 = Math.max(marqueeOrigin.sx, marqueeOrigin.cx)
      const y2 = Math.max(marqueeOrigin.sy, marqueeOrigin.cy)
      if (x2 - x1 > 6 && y2 - y1 > 6) {
        const w1 = screenToWorld(rect.left + x1, rect.top + y1, rect, props.viewport)
        const w2 = screenToWorld(rect.left + x2, rect.top + y2, rect, props.viewport)
        selectedIds.value = props.nodes
          .filter(n => n.type !== 'group' && n.x + n.width >= w1.x && n.x <= w2.x && n.y + n.height >= w1.y && n.y <= w2.y)
          .map(n => n.id)
      }
    }
    marqueeOrigin = null
    marqueeTick.value++
  }
  isPanning.value = false
  panOrigin = null
  nodeDragOrigin = null
  draggingIds.value = []
  activeGuides.value = []
  resizeState = null
  connectDraft.value = null
  hoverTargetNodeId.value = null
  try { viewportRef.value?.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
}

function onCanvasContextMenu(e: MouseEvent) {
  const rect = viewportRef.value?.getBoundingClientRect()
  if (!rect) return
  const w = screenToWorld(e.clientX, e.clientY, rect, props.viewport)
  contextMenu.value = { screenX: e.clientX - rect.left, screenY: e.clientY - rect.top, wx: w.x, wy: w.y }
}

function onNodeContextMenu(e: MouseEvent, node: CanvasNode) {
  const rect = viewportRef.value?.getBoundingClientRect()
  if (!rect) return
  if (!selectedIds.value.includes(node.id)) selectedIds.value = [node.id]
  const w = screenToWorld(e.clientX, e.clientY, rect, props.viewport)
  contextMenu.value = { screenX: e.clientX - rect.left, screenY: e.clientY - rect.top, wx: w.x, wy: w.y, node }
}

function addNodeAtWorld(type: CanvasNodeType, wx: number, wy: number) {
  const m = nodeTypeMeta(type)
  pushHistory()
  const node: CanvasNode = {
    id: uid(type),
    type,
    title: type === 'storyboard' ? `镜头 ${storyboardCount.value + 1}` : m.label,
    x: snapVal(wx - m.defaultW / 2, props.settings.snapToGrid),
    y: snapVal(wy - m.defaultH / 2, props.settings.snapToGrid),
    width: m.defaultW,
    height: m.defaultH,
    zIndex: type === 'group' ? 0 : 3,
    content: type === 'text' || type === 'script' ? '' : undefined,
    meta: type === 'storyboard' ? { duration: 4 } : undefined,
  }
  emit('update:nodes', [...props.nodes, node])
  selectedIds.value = [node.id]
  selectedEdgeId.value = null
}

function addNodeAtCenter(type: CanvasNodeType) {
  const rect = viewportRef.value?.getBoundingClientRect()
  if (!rect) return
  const c = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2, rect, props.viewport)
  addNodeAtWorld(type, c.x + (Math.random() - 0.5) * 40, c.y + (Math.random() - 0.5) * 40)
}

function spawnDramaAsset(type: 'character' | 'scene' | 'prop', item: any) {
  const rect = viewportRef.value?.getBoundingClientRect()
  const c = rect
    ? screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2, rect, props.viewport)
    : { x: 240, y: 240 }
  const img = normalizeMedia(item.image_url || item.imageUrl)
  const title = type === 'scene' ? `${item.location}${item.time ? ` · ${item.time}` : ''}` : item.name
  const m = nodeTypeMeta(type)
  pushHistory()
  const node: CanvasNode = {
    id: uid(type),
    type,
    title,
    x: snapVal(c.x - m.defaultW / 2, props.settings.snapToGrid),
    y: snapVal(c.y - m.defaultH / 2, props.settings.snapToGrid),
    width: m.defaultW,
    height: img ? m.defaultH : 112,
    zIndex: 3,
    entityKey: `${type === 'character' ? 'char' : type}:${item.id}`,
    entityType: type,
    entityId: item.id,
    thumbnail: img || undefined,
    mediaUrl: img || undefined,
    content: (item.appearance || item.prompt || item.description || '').slice(0, 180),
    meta: type === 'character' ? { role: item.role || '', hasVoice: Boolean(item.voice_audio_url || item.voiceAudioUrl) } : undefined,
  }
  emit('update:nodes', [...props.nodes, node])
  selectedIds.value = [node.id]
}

function selectEdge(id: string) {
  selectedEdgeId.value = id
  selectedIds.value = []
}

function patchSelected(patch: Partial<CanvasNode>) {
  const n = singleSelectedNode.value
  if (!n) return
  emit('update:nodes', props.nodes.map(x => x.id === n.id ? { ...x, ...patch } : x))
}
function patchSelectedMeta(metaPatch: Record<string, any>) {
  const n = singleSelectedNode.value
  if (!n) return
  emit('update:nodes', props.nodes.map(x => x.id === n.id ? { ...x, meta: { ...(x.meta || {}), ...metaPatch } } : x))
}

function updateEdgeKind(id: string, kind: CanvasEdgeKind) {
  pushHistory()
  emit('update:edges', props.edges.map(e => e.id === id ? { ...e, kind } : e))
}
function updateEdgeLabel(id: string, label: string) {
  emit('update:edges', props.edges.map(e => e.id === id ? { ...e, label } : e))
}

function onNodeRename(nodeId: string, title: string) {
  pushHistory()
  emit('update:nodes', props.nodes.map(n => n.id === nodeId ? { ...n, title } : n))
}

function duplicateSelected() {
  if (!selectedIds.value.length) return
  pushHistory()
  const copies = props.nodes
    .filter(n => selectedIds.value.includes(n.id))
    .map(n => ({ ...n, id: uid(n.type), x: n.x + 36, y: n.y + 36, entityKey: undefined }))
  emit('update:nodes', [...props.nodes, ...copies])
  selectedIds.value = copies.map(c => c.id)
}

function bringToFront() {
  const maxZ = Math.max(1, ...props.nodes.map(n => n.zIndex ?? 1))
  emit('update:nodes', props.nodes.map(n => selectedIds.value.includes(n.id) ? { ...n, zIndex: maxZ + 1 } : n))
}
function sendToBack() {
  emit('update:nodes', props.nodes.map(n => selectedIds.value.includes(n.id) ? { ...n, zIndex: n.type === 'group' ? 0 : 1 } : n))
}

function deleteSelected() {
  if (selectedEdgeId.value) {
    pushHistory()
    emit('update:edges', props.edges.filter(e => e.id !== selectedEdgeId.value))
    selectedEdgeId.value = null
    return
  }
  if (!selectedIds.value.length) return
  pushHistory()
  const delSet = new Set(selectedIds.value)
  emit('update:nodes', props.nodes.filter(n => !delSet.has(n.id)))
  emit('update:edges', props.edges.filter(e => !delSet.has(e.source) && !delSet.has(e.target)))
  selectedIds.value = []
}

async function inspectSelectedVideo() {
  const n = singleSelectedNode.value
  const url = selectedVideoUrl.value
  if (!n || !url) return
  inspectingVideo.value = true
  try {
    const res = await mediaToolsAPI.inspectVideo(url)
    const { specs, first_frame_url, grid_frame_url, sheet_url } = res
    const specText = `${specs.width}×${specs.height} · ${specs.aspect_ratio} · ${specs.fps}fps · ${specs.duration_sec}s${specs.has_audio ? ' · 含音轨' : ''}`
    pushHistory()
    const baseX = n.x + n.width + 72
    const newNodes: CanvasNode[] = []
    const newEdges: CanvasEdge[] = []
    const items = [
      { url: first_frame_url, title: `${n.title} · 首帧`, h: 190 },
      { url: grid_frame_url, title: `${n.title} · 10% 网格`, h: 190 },
      { url: sheet_url, title: `${n.title} · 2fps 4×3 拼图`, h: 210 },
    ]
    let cy = n.y
    for (const item of items) {
      if (!item.url) continue
      const id = uid('img')
      newNodes.push({
        id,
        type: 'image',
        title: item.title,
        x: baseX,
        y: cy,
        width: 280,
        height: item.h,
        zIndex: 3,
        mediaUrl: item.url,
        thumbnail: item.url,
        status: 'completed',
        content: specText,
      })
      newEdges.push({ id: uid('e'), source: n.id, target: id, kind: 'reference', label: '拆解' })
      cy += item.h + 24
    }
    if (newNodes.length) {
      emit('update:nodes', [...props.nodes, ...newNodes])
      emit('update:edges', [...props.edges, ...newEdges])
      toast.success(`拆解完成：${specText}`)
    }
  } catch (e: any) {
    toastError(e?.message || '视频拆解失败')
  } finally {
    inspectingVideo.value = false
  }
}

async function buildContactSheetFromSelected() {
  const urls = selectedImageUrls.value
  if (urls.length < 2) return
  buildingSheet.value = true
  try {
    const res = await mediaToolsAPI.contactSheet(urls, 'landscape')
    const picked = props.nodes.filter(n => selectedIds.value.includes(n.id))
    const maxX = Math.max(...picked.map(n => n.x + n.width))
    const avgY = Math.round(picked.reduce((s, n) => s + n.y, 0) / picked.length)
    const sheetId = uid('img')
    pushHistory()
    const sheetNode: CanvasNode = {
      id: sheetId,
      type: 'image',
      title: `2×2 质检拼图 (${res.count}张)`,
      x: maxX + 80,
      y: avgY,
      width: 360,
      height: 240,
      zIndex: 3,
      mediaUrl: res.url,
      thumbnail: res.url,
      status: 'completed',
      content: '检查：五官一致性 / 手指数量 / 镜像反射 / 穿帮杂物 / 表情是否重复',
    }
    const newEdges = picked.map(n => ({ id: uid('e'), source: n.id, target: sheetId, kind: 'reference' as const }))
    emit('update:nodes', [...props.nodes, sheetNode])
    emit('update:edges', [...props.edges, ...newEdges])
    selectedIds.value = [sheetId]
    toast.success('已生成 2×2 质检拼图节点')
  } catch (e: any) {
    toastError(e?.message || '拼图生成失败')
  } finally {
    buildingSheet.value = false
  }
}

const filteredSearchNodes = computed(() => {
  const q = nodeSearchQuery.value.trim().toLowerCase()
  if (!q) return props.nodes.filter(n => n.type !== 'group').slice(0, 20)
  return props.nodes.filter(n =>
    (n.title || '').toLowerCase().includes(q)
    || (n.content || '').toLowerCase().includes(q)
    || nodeTypeMeta(n.type).label.includes(q),
  ).slice(0, 24)
})

function openNodeSearch() {
  showNodeSearch.value = true
  nodeSearchQuery.value = ''
  nextTick(() => searchInputRef.value?.focus())
}

function jumpToNode(node: CanvasNode) {
  showNodeSearch.value = false
  selectedIds.value = [node.id]
  selectedEdgeId.value = null
  const k = clamp(props.viewport.k, 0.55, 1.25)
  updateViewport({
    k,
    x: viewSize.value.w / 2 - (node.x + node.width / 2) * k,
    y: viewSize.value.h / 2 - (node.y + node.height / 2) * k,
  })
}

function jumpToFirstSearchMatch() {
  const first = filteredSearchNodes.value[0]
  if (first) jumpToNode(first)
}

function applyAlign(mode: AlignMode) {
  if (selectedIds.value.length < 2) return
  pushHistory()
  emit('update:nodes', alignNodes(props.nodes, selectedIds.value, mode))
}

function openLightbox(url: string, title: string) {
  lightbox.value = { url, title }
}

function onCanvasDoubleClick(e: MouseEvent) {
  if (e.target !== viewportRef.value && !(e.target as Element)?.classList?.contains('ic-world')) return
  onCanvasContextMenu(e)
}

function exportCanvasJson() {
  const blob = new Blob([JSON.stringify({ nodes: props.nodes, edges: props.edges, viewport: props.viewport, settings: props.settings }, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `kinolab-canvas-${Date.now()}.json`
  a.click()
  URL.revokeObjectURL(url)
  toast.success('已导出画布 JSON')
}

function startInspectorResize(e: PointerEvent) {
  const startX = e.clientX
  const startW = inspectorWidth.value
  const onMove = (ev: PointerEvent) => {
    inspectorWidth.value = clamp(startW + (startX - ev.clientX), 250, 460)
  }
  const onUp = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}

function onPaste(e: ClipboardEvent) {
  if (isTyping(e.target)) return
  const items = e.clipboardData?.items
  if (!items) return
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile()
      const rect = viewportRef.value?.getBoundingClientRect()
      if (file && rect) {
        e.preventDefault()
        const w = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2, rect, props.viewport)
        uploadAndAttach(file, undefined, w)
        return
      }
    }
  }
}

function runAutoLayout() {
  pushHistory()
  const next = autoLayoutNodes(props.nodes, props.edges)
  emit('update:nodes', next)
  requestAnimationFrame(() => fitAll())
}

function acceptForNode(type: CanvasNodeType) {
  if (type === 'video') return 'video/mp4,video/webm,video/quicktime'
  if (type === 'audio') return 'audio/mpeg,audio/wav,audio/mp4,audio/aac'
  return 'image/png,image/jpeg,image/webp,image/gif'
}

async function uploadAndAttach(file: File, targetNode?: CanvasNode, worldPos?: { x: number; y: number }) {
  uploadingMedia.value = true
  try {
    let url = ''
    let kind: 'image' | 'video' | 'audio' = 'image'
    if (file.type.startsWith('video/')) {
      kind = 'video'
      url = (await uploadAPI.video(file)).url
    } else if (file.type.startsWith('audio/')) {
      kind = 'audio'
      url = (await uploadAPI.audio(file)).url
    } else {
      kind = 'image'
      url = (await uploadAPI.image(file)).url
    }
    pushHistory()
    if (targetNode) {
      patchSelected({
        mediaUrl: url,
        thumbnail: kind === 'image' ? url : targetNode.thumbnail,
        status: 'completed',
        meta: kind === 'video' ? { ...(targetNode.meta || {}), videoUrl: url } : { ...(targetNode.meta || {}), imageUrl: url },
      })
    } else {
      const m = nodeTypeMeta(kind)
      const wx = worldPos?.x ?? 200
      const wy = worldPos?.y ?? 200
      const node: CanvasNode = {
        id: uid(kind),
        type: kind,
        title: file.name.replace(/\.[^.]+$/, ''),
        x: Math.round(wx - m.defaultW / 2),
        y: Math.round(wy - m.defaultH / 2),
        width: m.defaultW,
        height: m.defaultH,
        zIndex: 3,
        mediaUrl: url,
        thumbnail: kind === 'image' ? url : undefined,
        status: 'completed',
      }
      emit('update:nodes', [...props.nodes, node])
      selectedIds.value = [node.id]
    }
  } catch (e: any) {
    toastError(e?.message || '上传素材失败')
  } finally {
    uploadingMedia.value = false
  }
}

function onInspectorFileUpload(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file && singleSelectedNode.value) {
    uploadAndAttach(file, singleSelectedNode.value)
  }
  input.value = ''
}

function onCanvasDrop(e: DragEvent) {
  const file = e.dataTransfer?.files?.[0]
  const rect = viewportRef.value?.getBoundingClientRect()
  if (!file || !rect) return
  const w = screenToWorld(e.clientX, e.clientY, rect, props.viewport)
  uploadAndAttach(file, undefined, w)
}

function isTyping(target: EventTarget | null) {
  const el = target instanceof Element ? target : null
  return Boolean(el?.closest('input,textarea,select,[contenteditable="true"]'))
}

function onKeyDown(e: KeyboardEvent) {
  if (isTyping(e.target)) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      emit('save-now')
    }
    return
  }
  if (e.code === 'Space' && !e.repeat) {
    e.preventDefault()
    spaceHeld.value = true
    return
  }
  const mod = e.metaKey || e.ctrlKey
  const key = e.key.toLowerCase()
  if (mod && key === 'k') { e.preventDefault(); openNodeSearch(); return }
  if (mod && key === 's') { e.preventDefault(); emit('save-now'); return }
  if (mod && key === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return }
  if (mod && key === 'd') { e.preventDefault(); duplicateSelected(); return }
  if (key === 'delete' || key === 'backspace') { e.preventDefault(); deleteSelected(); return }
  if (key === 'escape') { selectedIds.value = []; selectedEdgeId.value = null; contextMenu.value = null; showShortcuts.value = false; showNodeSearch.value = false; lightbox.value = null; return }
  if (key === 'v') { tool.value = 'select'; return }
  if (key === 'h') { tool.value = 'pan'; return }
  if (key === 'f') { fitAll(); return }
  if (key === '0') { resetZoom(); return }
  if (key === 't') { addNodeAtCenter('text'); return }
  if (key === 's') { addNodeAtCenter('storyboard'); return }
  if (key === 'i') { addNodeAtCenter('image'); return }
  if (key === 'g') { addNodeAtCenter('group'); return }
}
function onKeyUp(e: KeyboardEvent) {
  if (e.code === 'Space') spaceHeld.value = false
}

let resizeObs: ResizeObserver | null = null
onMounted(() => {
  const el = viewportRef.value
  if (el) {
    viewSize.value = { w: el.clientWidth, h: el.clientHeight }
    resizeObs = new ResizeObserver(() => {
      viewSize.value = { w: el.clientWidth, h: el.clientHeight }
    })
    resizeObs.observe(el)
  }
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('paste', onPaste)
})
onBeforeUnmount(() => {
  resizeObs?.disconnect()
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('paste', onPaste)
})

defineExpose({ fitAll, undo, redo, canUndo: computed(() => undoStack.value.length > 0), canRedo: computed(() => redoStack.value.length > 0) })
</script>

<style scoped>
.ic-shell {
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
  width: 100%;
  overflow: hidden;
  background: var(--surface-canvas);
}

.ic-viewport {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  cursor: default;
  touch-action: none;
}
.ic-viewport.is-panning { cursor: grab; }
.ic-viewport.is-panning:active { cursor: grabbing; }

.ic-viewport.bg-dots {
  background-image: radial-gradient(circle, var(--canvas-dot) 1.2px, transparent 1.2px);
}
.ic-viewport.bg-lines {
  background-image:
    linear-gradient(to right, var(--canvas-line) 1px, transparent 1px),
    linear-gradient(to bottom, var(--canvas-line) 1px, transparent 1px);
}

.ic-world {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
  will-change: transform;
}

.ic-edges {
  position: absolute;
  top: 0;
  left: 0;
  width: 1px;
  height: 1px;
  overflow: visible;
  pointer-events: none;
  z-index: 1;
}
.ic-edge-hit { pointer-events: stroke; cursor: pointer; }
.ic-edge-line { pointer-events: none; transition: stroke 0.14s, stroke-width 0.14s; }
.ic-edge-label-bg { fill: var(--panel-bg); stroke: var(--border-strong); stroke-width: 1; }
.ic-edge-label-text { fill: var(--text-1); font-size: 10px; font-weight: 600; font-family: var(--font-body); }

.ic-marquee {
  position: absolute;
  border: 1.5px solid var(--accent);
  background: var(--accent-bg);
  border-radius: 4px;
  pointer-events: none;
  z-index: 50;
}

.ic-float-bar {
  position: absolute;
  transform: translate(-50%, -100%);
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  border-radius: 10px;
  border: 1px solid var(--panel-border);
  background: var(--surface-overlay);
  backdrop-filter: blur(16px);
  box-shadow: var(--shadow-lg);
  z-index: 60;
}
.ic-fb-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-1);
  font-size: 11.5px;
  font-weight: 560;
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}
.ic-fb-btn:hover { background: var(--bg-hover); color: var(--text-0); }
.ic-fb-btn.ic-fb-accent { color: var(--accent-text); background: var(--accent-bg); }
.ic-fb-btn.danger:hover { background: var(--error-bg); color: var(--error); }

.ic-zoom-dock {
  position: absolute;
  left: 16px;
  bottom: 16px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 38px;
  padding: 0 6px;
  border-radius: 11px;
  border: 1px solid var(--panel-border);
  background: var(--surface-overlay);
  backdrop-filter: blur(16px);
  box-shadow: var(--shadow-lg);
  z-index: 55;
}
.ic-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}
.ic-icon-btn:hover { background: var(--bg-hover); color: var(--text-0); }
.ic-icon-btn.active { background: var(--accent-bg); color: var(--accent-text); }
.ic-zoom-readout {
  min-width: 44px;
  height: 26px;
  padding: 0 4px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-0);
  font-size: 11.5px;
  font-weight: 620;
  cursor: pointer;
}
.ic-zoom-readout:hover { background: var(--bg-hover); }
.ic-sep { width: 1px; height: 18px; background: var(--border); margin: 0 3px; }

.ic-minimap-wrap {
  position: absolute;
  left: 16px;
  bottom: 64px;
  z-index: 54;
}

.ic-create-dock {
  position: absolute;
  left: auto;
  right: 16px;
  bottom: 16px;
  transform: none;
  max-width: calc(100% - 340px);
  overflow-x: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 44px;
  padding: 0 7px;
  border-radius: 13px;
  border: 1px solid var(--panel-border);
  background: var(--surface-overlay);
  backdrop-filter: blur(18px);
  box-shadow: var(--shadow-lg);
  z-index: 56;
}
.ic-dock-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 9px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-1);
  font-size: 12px;
  font-weight: 560;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s, color 0.12s;
}
.ic-dock-btn:hover { background: var(--bg-hover); color: var(--text-0); }
.ic-dock-btn.active { background: var(--accent-gradient); color: #fff; box-shadow: 0 2px 8px var(--accent-glow); }

.ic-shortcuts {
  position: absolute;
  left: 16px;
  bottom: 64px;
  width: 248px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--panel-border);
  background: var(--surface-overlay);
  backdrop-filter: blur(18px);
  box-shadow: var(--shadow-xl);
  z-index: 70;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.ic-sc-title { font-size: 12px; font-weight: 700; color: var(--text-0); margin-bottom: 2px; }
.ic-sc-row { display: flex; align-items: center; justify-content: space-between; font-size: 11.5px; color: var(--text-2); }
.ic-sc-row kbd {
  font-family: var(--font-mono);
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--bg-2);
  border: 1px solid var(--border);
  color: var(--text-1);
}

.ic-ctx {
  position: absolute;
  min-width: 152px;
  padding: 5px;
  border-radius: 11px;
  border: 1px solid var(--panel-border);
  background: var(--surface-overlay);
  backdrop-filter: blur(18px);
  box-shadow: var(--shadow-xl);
  display: flex;
  flex-direction: column;
  gap: 1px;
  z-index: 80;
}
.ic-ctx button {
  padding: 7px 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-1);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.ic-ctx button:hover { background: var(--bg-hover); color: var(--text-0); }
.ic-ctx button.danger { color: var(--error); }
.ic-ctx button.danger:hover { background: var(--error-bg); }
.ic-ctx-sep { height: 1px; background: var(--border); margin: 4px 2px; }

.ic-upload-toast {
  position: absolute;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  padding: 8px 16px;
  border-radius: 99px;
  background: var(--inverse-surface);
  color: var(--on-inverse);
  font-size: 12.5px;
  font-weight: 600;
  box-shadow: var(--shadow-lg);
  z-index: 85;
}

.ic-inspector-toggle {
  position: absolute;
  top: 14px;
  right: 14px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 11px;
  border-radius: 9px;
  border: 1px solid var(--panel-border);
  background: var(--surface-overlay);
  backdrop-filter: blur(16px);
  color: var(--text-1);
  font-size: 12px;
  font-weight: 560;
  cursor: pointer;
  z-index: 50;
}

/* Right Inspector Rail */
.ic-inspector {
  width: 288px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--border);
  background: var(--panel-bg);
  z-index: 45;
}
.ic-insp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 44px;
  padding: 0 12px 0 14px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}
.ic-insp-title { font-size: 12.5px; font-weight: 680; color: var(--text-0); }
.ic-insp-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}

.ic-field { display: flex; flex-direction: column; gap: 5px; }
.ic-field label { font-size: 11px; font-weight: 640; color: var(--text-2); letter-spacing: 0.02em; }
.ic-field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-items: end; }
.ic-textarea { font-size: 12.5px; min-height: 110px; }
.ic-mono-dim { font-size: 11.5px; color: var(--text-2); }
.ic-upload-row { display: flex; gap: 8px; flex-wrap: wrap; }
.ic-file-btn { cursor: pointer; }
.ic-insp-actions { display: flex; flex-direction: column; gap: 8px; padding-top: 6px; border-top: 1px solid var(--border-subtle); }

.ic-edge-kinds { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.ic-kind-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg-1);
  color: var(--text-1);
  font-size: 11.5px;
  cursor: pointer;
}
.ic-kind-btn.active { border-color: var(--accent); background: var(--accent-bg); color: var(--accent-text); font-weight: 620; }
.ic-kind-dot { width: 7px; height: 7px; border-radius: 50%; }

.ic-stats-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.ic-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 10px 6px;
  border-radius: 9px;
  background: var(--bg-1);
  border: 1px solid var(--border-subtle);
}
.ic-stat b { font-size: 18px; font-weight: 700; color: var(--text-0); font-variant-numeric: tabular-nums; line-height: 1.2; }
.ic-stat span { font-size: 11px; color: var(--text-2); }

.ic-asset-browser { display: flex; flex-direction: column; gap: 12px; }
.ic-ab-head { font-size: 11.5px; font-weight: 680; color: var(--text-0); }
.ic-ab-group { display: flex; flex-direction: column; gap: 5px; }
.ic-ab-label { font-size: 10.5px; font-weight: 600; color: var(--text-3); text-transform: uppercase; letter-spacing: 0.04em; }
.ic-ab-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 5px 7px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-1);
  color: var(--text-1);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.12s, background 0.12s;
}
.ic-ab-item:hover { border-color: var(--accent-border); background: var(--accent-bg); color: var(--text-0); }
.ic-ab-thumb {
  width: 26px;
  height: 26px;
  border-radius: 6px;
  object-fit: cover;
  flex-shrink: 0;
  background: var(--bg-2);
}
.ic-ab-ph { display: inline-flex; align-items: center; justify-content: center; color: var(--text-3); }

.ic-hint { font-size: 12px; line-height: 1.6; color: var(--text-2); }

@media (max-width: 960px) {
  .ic-dock-lbl { display: none; }
  .ic-inspector { position: absolute; right: 0; top: 0; bottom: 0; box-shadow: var(--shadow-xl); }
}

.ic-guide {
  position: absolute;
  pointer-events: none;
  z-index: 48;
  opacity: 0.78;
}
.ic-guide-x {
  top: -10000px;
  bottom: -10000px;
  width: 0;
  border-left: 1px dashed var(--accent);
}
.ic-guide-y {
  left: -10000px;
  right: -10000px;
  height: 0;
  border-top: 1px dashed var(--accent);
}

.ic-search-overlay {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.36);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 84px;
  z-index: 90;
}
.ic-search-box {
  width: min(460px, calc(100% - 32px));
  border-radius: 13px;
  border: 1px solid var(--panel-border);
  background: var(--surface-overlay);
  box-shadow: var(--shadow-xl);
  overflow: hidden;
}
.ic-search-input-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
  color: var(--text-2);
}
.ic-search-input {
  flex: 1;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-0);
  font-family: var(--font-body);
  font-size: 13.5px;
}
.ic-search-list {
  max-height: 290px;
  overflow-y: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ic-search-item {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-1);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.ic-search-item:hover { background: var(--accent-bg); color: var(--text-0); }
.ic-search-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.ic-search-type { font-size: 10.5px; padding: 1px 6px; border-radius: 4px; background: var(--bg-2); color: var(--text-2); flex-shrink: 0; }
.ic-search-title { flex: 1; min-width: 0; font-weight: 560; }
.ic-search-empty { padding: 18px; text-align: center; color: var(--text-3); font-size: 12px; }

.ic-lightbox {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.84);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px;
  z-index: 95;
}
.ic-lightbox-inner {
  max-width: 92%;
  max-height: 92%;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ic-lightbox-img {
  max-width: 100%;
  max-height: 78vh;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: var(--shadow-xl);
  object-fit: contain;
}
.ic-lightbox-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  color: #f3f1ec;
  font-size: 13px;
  font-weight: 560;
}

.ic-align-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 5px;
}
.ic-align-btn {
  height: 28px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg-1);
  color: var(--text-1);
  font-size: 11px;
  font-weight: 560;
  cursor: pointer;
  transition: all 0.12s;
}
.ic-align-btn:hover { border-color: var(--accent); background: var(--accent-bg); color: var(--accent-text); }

.ic-inspector { position: relative; }
.ic-insp-resizer {
  position: absolute;
  top: 0;
  bottom: 0;
  left: -4px;
  width: 8px;
  cursor: col-resize;
  z-index: 50;
}
.ic-insp-resizer:hover {
  background: color-mix(in srgb, var(--accent) 42%, transparent);
}

</style>
