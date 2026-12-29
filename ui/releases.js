'use strict'
// Append a release at the top. Older reports ship with every installation.
const releases=[
 {version:'0.1.10',date:'2026-12-29',title:'分类预算对齐，直接在标题旁设置上限',
  features:[
   '餐饮、居住等大类只显示一次，已用金额和月上限与标题并排。没有支出时显示 ¥0.00。',
   '空白上限以灰色 0 占位，保存时仍为不限。手动输入 0 后，每次新增正支出都会提醒。'
  ],
  fixes:[
   '各行金额靠右对齐，输入框保持等宽。千位金额和不同长度的分类名不再挤偏输入框。',
   '同排卡片的子类逐行对齐，设置部分预算或出现超额提示时也不会错位。'
  ]},
 {version:'0.1.9',date:'2026-12-29',title:'记不清时间，也能补记',
  features:[
   '在本机参考日期标题、学期、相邻记录、相对日期和早午晚餐等线索推断时间，预览中可查看依据和逐笔修改。',
   '缺少日期时，在应用里选择大致时间。可用刚刚、昨天、上周等快捷选项，也能只记到月份、上中下旬、年份或自定义范围。',
   '支持同组批量补时间、单笔修改和先跳过。手动填写和编辑已有流水也可选择大致时间。'
  ],
  fixes:[
   '不再把漏写日期的旧账自动算到今天。只有日期的记录不再显示为中午 12 点。',
   '报表、流水和导出件保留时间精度。只有覆盖完整范围的统计才计入该笔金额，跨月范围不占用单月预算。'
  ]},
 {version:'0.1.8',date:'2026-12-29',title:'统一模型设置与一键更新',
  features:[
   '在「设置 → 模型服务」只需选择一次「收支总结」。导入分类和总结共用所选服务，选「本机统计」即可全部在本机处理。',
   '右上角出现新版时，点击即可保存文字草稿、下载、校验、安装并自动重启。进度留在当前页，安装开始前可以取消。'
  ],
  fixes:[
   '有未提交的附件、预算或设置时，更新前会先提醒。取消更新或连接失败时保留当前输入。',
   '缩短自定义日期范围框，让日历图标靠近日期。概览、流水明细和报告同步调整。',
   '修正窄窗口下更新按钮挤占搜索和窗口控制区的问题。'
  ]},
 {version:'0.1.7',date:'2026-12-29',title:'长账单、GPT 实时分类与存档迁移',
  features:[
   '核对时默认使用 GPT API。按收支方向和说明去重，分批显示进度，可随时停止或手动改分类。金额、日期由本机处理。',
   '识别单独成行的月日和学期标题，跨年自动顺延。缺失日期可按时段补填，未选流水可单独查看。',
   '设置 → 本机存储可迁移所有账户和草稿，核验完成立即启用新位置。最近 7 天内最多成功迁移 2 次。',
   '输入框旁新增格式示例、离线试算和五种账单模板。聊天框与文件每批合计最多 25 万条候选。'
  ],
  fixes:[
   '修复文字没超字符限制、Word 没超文件限制，却在解析时因超过 2,000 行被整批拒绝的问题。',
   '长文本改为按可见区域显示，增量更新字符数，优化中文输入法、选区替换和草稿保存。'
  ]},
 {version:'0.1.6',date:'2026-12-29',title:'GitHub 在线更新与应用内进度',
  features:[
   '从 GitHub Releases 检查和下载新版，无需登录 GitHub。可在设置中关闭自动检查，仍可随时手动检查。',
   '在本页确认版本、下载大小和包类型。下载、校验和增量安装都有进度与用时，安装前可以取消。'
  ],
  fixes:[
   '移除独立更新窗口。增量安装完成后才重启拾账，缩短主窗口关闭的时间。',
   '断网、下载不完整或校验失败时显示具体原因。检查失败不会显示为已是最新版本。'
  ]},
 {version:'0.1.5',date:'2026-12-29',title:'更新进度与自动重启',
  features:[
   '检查更新、验证文件、安装和重启都会显示进度、当前步骤和已用时间。准备阶段可以取消，安装期间可以最小化。',
   '安装完成后自动打开新版拾账。若启动失败，可单独重试打开，无需重复安装。'
  ],
  fixes:[
   '改用独立的更新程序接续安装，主窗口关闭后仍能查看进度。只有确认新版窗口可见、首页或登录页就绪才会提示完成。',
   '并行校验运行时文件，移除重启时的固定等待。保留版本、签名、程序文件和安装包完整性检查。'
  ]},
 {version:'0.1.4',date:'2026-12-29',title:'实时收支、输入限制与操作确认',
  features:[
   '实时概览、明细和报告显示最近 5 分钟的流水。起止时间精确到秒，跨日时标明日期。趋势图可按分钟查看。',
   '在记账框下方查看用量。点击用量或打开「设置 → 输入限制」，可以按账户调整文字、文件和解压上限。',
   '密码框右侧的眼睛可单独显示或隐藏内容。切换到其他窗口时自动隐藏。',
   '退出登录、清除快捷登录、移除或替换密钥、重设验证凭据前，先说明影响并再次确认。',
   '更新日志保留历次版本报告，支持离线查看。'
  ],
  fixes:[
   '聊天框粘贴超长文本时保留原输入。文件与链接合并计数，下载时也检查实际总大小。',
   '打开历史报告时保留原始起止时间。实时刷新不会打断记账框的中文输入。'
  ]},
 {version:'0.1.3',date:'2026-12-29',title:'统一密码长度要求',
  features:['新建账户、修改密码和使用恢复码重设密码时，最低长度统一为 8 位。继续使用原有账户即可。'],
  fixes:['让输入提示、强度检测与账户验证使用相同的最低长度，避免合格的 8 位密码被拒绝。']},
 {version:'0.1.2',date:'2026-12-29',title:'增量安装后自动重启',
  features:['独立的重启程序会在安装结束后重新打开拾账，兼容的运行时和依赖可连续复用。'],
  fixes:['修复更新完成后重启不稳定的问题，保留原有配置和工作区。']},
 {version:'0.1.1',date:'2026-12-29',title:'报告恢复与模型路径',
  features:['可手动指定本机模型客户端的命令行程序。月报会单独标出未来日期。'],
  fixes:['撤回账本变更时恢复原有报告，未来日期不计入漏记天数。','修正 Windows 下读取 PDF 文字资源的路径。']},
 {version:'0.1.0',date:'2026-12-29',title:'拾账首次预览',
  features:['本机账户与独立加密账本。支持文字、账单附件和公开链接，入账前核对金额、分类和疑似重复记录。',
   '按时间查看收支，为分类设置月预算，超额后每次继续提醒。支持金额验证、分类修正记忆与连续撤回。',
   '按需或定期生成支出、收入和差额报告。支持模型总结、图表筛选与 HTML、CSV 导出。'],
  fixes:[]}
]
function updates(){
 const last=state.updateStatus
 const receipt=last?.status==='ready'?' · 已完成更新并打开新版':last?.status==='failed'?' · 上次安装未完成，请重新检查':last?.status==='reopen-failed'?' · 上次更新未确认窗口就绪':''
 const channel='GitHub Releases'
 const status=state.latest?'发现 v'+E(state.latest.version)+' · '+(state.latest.delta?'增量更新':'完整安装包')+' · '+downloadSize(state.latest.bytes)+' · '+channel:'当前版本 v'+E(state.version)+' · '+channel+(state.checked?' · 已是最新版本':'')+receipt
 const actions=btn('check','检查更新','refresh-cw','primary')+btn('nav','设置','settings-2','outline','data-id="settings"')
 return heading('更新日志',actions)+'<div id="updateStatus" class="flex sub"><span class="grow">'+status+'</span>'+(state.latest?btn('quickUpdate','更新并重启','download','outline','data-id="'+E(state.latest.version)+'"'):'')+'</div><div class="timeline">'+releases.map(r=>`<section class="release card">
  <div class="flex"><span class="version">v${E(r.version)}</span>${r.version===state.version?'<span class="latest">当前版本</span>':''}<span class="grow"></span><time class="sub">${E(r.date)}</time></div>
  <h2>${E(r.title)}</h2>${[['features','新增功能','plus-circle'],['fixes','问题修复','check-circle-2']].filter(([key])=>r[key].length).map(([key,t,ic])=>'<h3 class="flex">'+icon(ic)+t+'</h3><ul>'+r[key].map(v=>'<li>'+E(v)+'</li>').join('')+'</ul>').join('')}</section>`).join('')+'</div>'
}
if(typeof module!=='undefined')module.exports=releases
