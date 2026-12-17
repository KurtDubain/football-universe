# 采样重做的赛事音乐（music-v2）

八首成品：赛季床三首、世界杯主题两首、典礼三首。钢弦吉他与架子鼓用开源采样，
贝斯和全部合成器音色由代码合成。五个杯赛身份主题仍由
`scripts/generate-tournament-music.ts` 生成，不在本管线内。

## 依赖

- Node（直接跑 `.mjs`，不需要 tsx）
- macOS 自带的 `/usr/bin/afconvert`（AAC 编码与解码复测）
- 两个音源包，见 `sources.json`。采样不入库，缓存目录是 gitignored 的 `output/audio-sources/`

## 取回音源

```sh
mkdir -p output/audio-sources/downloads output/audio-sources/unpack/guitar output/audio-sources/unpack/drums
cd output/audio-sources
curl -fL -o downloads/FSS-SteelStringGuitar-SFZ-20200521.tar.xz \
  https://freepats.zenvoid.org/Guitar/FSS-SteelStringGuitar/FSS-SteelStringGuitar-SFZ-20200521.tar.xz
curl -fL -o downloads/FreePatsGM-Percussion-SFZ-20200822.tar.xz \
  https://freepats.zenvoid.org/SoundSets/GM-PercussionSet/FreePatsGM-Percussion-SFZ-20200822.tar.xz
shasum -a 256 downloads/*.tar.xz   # 与 sources.json 里的 sha256 逐条核对
bsdtar -xf downloads/FSS-SteelStringGuitar-SFZ-20200521.tar.xz -C unpack/guitar
bsdtar -xf downloads/FreePatsGM-Percussion-SFZ-20200822.tar.xz -C unpack/drums
```

## 渲染

```sh
node scripts/music-v2/tools/render-song.mjs bed-a          # 单首
node scripts/music-v2/tools/render-all.mjs                 # 全部八首
node scripts/music-v2/tools/render-all.mjs --only=bed-a,cup-theme
pnpm music:generate:v2                                     # 等同 render-all
```

渲染会重写 `src/assets/audio/` 下对应的成品；24 位母带 WAV、解码复测 WAV 和
`report.json` 写到 gitignored 的 `output/music-build/<曲目>/`。加 `--no-encode`
只出母带与指标，不碰已提交资产。

重渲的音频与已提交成品逐样本一致（解码 PCM 的 sha256 相同）；`afconvert` 会在
MP4 容器里写创建时间戳，所以重渲仍会改动 12 个字节的容器元数据，git 会显示
这八个文件被修改。

## 曲目、资产与场景

| 曲目 | 资产 | 场景 | 时长 | 字节 | 响度 | 峰值 | 场景 gain |
|---|---|---|---|---|---|---|---|
| bed-a | `league-season-bed-a.m4a` | `league_season` | 72.4 s | 1,074,764 | −17.0 LUFS | −1.0 dBFS | 0.47 |
| bed-b | `league-season-bed-b.m4a` | `league_season` | 67.0 s | 987,632 | −16.0 | −1.6 | 0.47 |
| night-bed | `league-season-night.m4a` | `league_season` | 72.0 s | 1,058,882 | −17.4 | −1.4 | 0.47 |
| final-theme | `world-cup-theme-v2.m4a` | `world_cup` | 69.4 s | 1,029,920 | −16.2 | −1.1 | 0.53 |
| cup-theme | `world-cup-final-v2.m4a` | `world_cup_final` | 63.0 s | 941,410 | −16.0 | −1.0 | 0.52 |
| ceremony-champion | `world-cup-champion-v2.m4a` | `world_cup_champion` | 19.3 s | 312,321 | −16.0 | −1.9 | 0.71 |
| ceremony-opening | `ceremony-opening-v1.m4a` | `season_opening` / `world_cup_opening` | 20.7 s | 326,560 | −15.9 | −2.4 | 0.61 / 0.64 |
| ceremony-closing | `ceremony-closing-v1.m4a` | `season_closing` / `world_cup_closing` | 22.4 s | 356,800 | −16.0 | −1.9 | 0.63 / 0.64 |

全部零削波、零缺失采样；AAC 解码后峰值最高 −0.8 dBFS，解码响度与母带相差 ≤0.1 LU。
八首合计 6,088,289 字节；连同保留的五首杯赛主题，`src/assets/audio/` 共 13 个文件、
7,686,068 字节（7.33 MiB）。

## 增益校准

`src/feedback/ambient-music.ts` 的 gain 按有效响度对齐：每个场景保持替换前的有效
响度（曲目 LUFS + 20·log10(gain)），所以床仍然最轻、夺冠仍然最响、典礼仍然压在杯赛
主题前面。旧曲的 LUFS 是用 `tools/analyze-track.mjs` 解码实测的，不是沿用文档里的
RMS 口径。

| 场景 | 旧资产（实测 LUFS） | 旧 gain | 旧有效 | 新曲（LUFS） | 新 gain | 新有效 |
|---|---|---|---|---|---|---|
| `league_season` | `league-season-v1/v2/v3`（−10.5 / −10.8 / −9.4） | 0.22 | −23.4 | bed-a / bed-b / night-bed（−17.0 / −16.0 / −17.4） | 0.47 | −23.6 / −22.6 / −24.0 |
| `world_cup` | `world-cup-theme-v1`（−12.3） | 0.34 | −21.7 | final-theme（−16.2） | 0.53 | −21.7 |
| `world_cup_final` | `world-cup-final-v1`（−12.8） | 0.36 | −21.6 | cup-theme（−16.0） | 0.52 | −21.7 |
| `world_cup_champion` | `world-cup-champion-v1`（−11.3） | 0.41 | −19.0 | ceremony-champion（−16.0） | 0.71 | −19.0 |
| `season_opening` | `season-opening-v1`（−10.2） | 0.32 | −20.1 | ceremony-opening（−15.9） | 0.61 | −20.2 |
| `season_closing` | `season-closing-v1`（−9.9） | 0.31 | −20.1 | ceremony-closing（−16.0） | 0.63 | −20.0 |
| `world_cup_opening` | `world-cup-opening-v1`（−9.9） | 0.32 | −19.8 | ceremony-opening（−15.9） | 0.64 | −19.8 |
| `world_cup_closing` | `world-cup-closing-v1`（−9.8） | 0.31 | −20.0 | ceremony-closing（−16.0） | 0.64 | −19.9 |

床的三首共用一个场景 gain，彼此相差 1.4 dB，与替换前曲池的离散度一致。

## 自检工具

- `tools/scan-samples.mjs <目录> [--all]`：盘点采样文件的格式、时长与电平
- `tools/test-sampler.mjs`：采样器音准、起音响度、时序与释放
- `tools/pitch-over-time.mjs`：区分起音瞬态与系统性音高偏差
- `tools/build-tuning-table.mjs`：重算 `tuning/guitar.json`（需要采样）
- `tools/test-synth.mjs`、`tools/test-drums.mjs`：合成器与鼓组自检
- `tools/analyze-track.mjs <文件> [--json 输出]`：任意 wav/m4a 的客观指标

## 许可

两个音源都来自 FreePats，逐条许可、来源与例外写在 `sources.json` 里，许可页是
<https://freepats.zenvoid.org/licenses.html>。FreePats 的「GPL + 例外」授权已停止
接受新贡献，但已发布的采样仍带该例外：把未改动的采样混入作品，不会使整作落入
GPL。成品是采样与本项目编曲、合成音色的混合，不包含第三方录音的整段复制。
