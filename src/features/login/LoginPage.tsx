import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowRight,
  CaretDown,
  CaretUp,
  DiceFive,
  Eye,
  EyeSlash,
  GlobeHemisphereWest,
  Key,
  Lightning,
  LinkSimple,
  MapTrifold,
  ShieldCheck,
  SignOut,
  Sparkle,
  Trash,
  UploadSimple,
  UsersThree
} from '@phosphor-icons/react';
import { Avatar } from '../../components/common/Avatar';
import { AVATAR_PRESETS, ROLES, getAvatarToneClass } from '../../constants/game';
import { compressAvatarFile } from '../../services/avatar';
import {
  clampClientElo,
  generateRoomCode,
  generateRoomPassword,
  loadPrefs,
  sanitizeInviteParam,
  sanitizeRoomParam
} from '../../services/prefs';
import { useMatchStore } from '../../store/useMatchStore';

export function LoginPage() {
  const entering = useMatchStore((s) => s.entering);
  const isAdmin = useMatchStore((s) => s.isAdmin);
  const adminEnabled = useMatchStore((s) => s.adminEnabled);
  const enterRoom = useMatchStore((s) => s.enterRoom);
  const authenticateAdmin = useMatchStore((s) => s.authenticateAdmin);
  const logoutAdmin = useMatchStore((s) => s.logoutAdmin);
  const openModal = useMatchStore((s) => s.openModal);
  const pushToast = useMatchStore((s) => s.pushToast);

  const [initialPrefs] = useState(() => loadPrefs());
  const [urlParams] = useState(() => {
    const sp = new URLSearchParams(window.location.search);
    return {
      room: sanitizeRoomParam(sp.get('room')),
      invite: sanitizeInviteParam(sp.get('invite'))
    };
  });

  const [invitedMode, setInvitedMode] = useState(Boolean(urlParams.room));
  const [inviteToken, setInviteToken] = useState(urlParams.invite);
  const [roomId, setRoomId] = useState(urlParams.room || generateRoomCode());
  const [roomPassword, setRoomPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [nickname, setNickname] = useState(initialPrefs.nickname);
  const [elo, setElo] = useState(String(initialPrefs.elo));
  const [role, setRole] = useState(initialPrefs.role);
  const [avatarColor, setAvatarColor] = useState(initialPrefs.avatarColor);
  const [avatarUrl, setAvatarUrl] = useState('');

  const [adminExpanded, setAdminExpanded] = useState(Boolean(isAdmin));
  const [adminKeyInput, setAdminKeyInput] = useState('');
  const [showAdminKey, setShowAdminKey] = useState(false);
  const [joinAsReferee, setJoinAsReferee] = useState(true);
  const [verifyingAdmin, setVerifyingAdmin] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<{
    nickname?: string;
    elo?: string;
    roomId?: string;
    password?: string;
  }>({});

  const usingAdminBypass = Boolean(isAdmin || adminKeyInput.trim());
  const passwordOptional = Boolean(inviteToken || usingAdminBypass);

  const handleAvatarFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressAvatarFile(file);
      setAvatarUrl(dataUrl);
      pushToast('头像已压缩并更新', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '头像处理失败', 'warn');
    } finally {
      input.value = '';
    }
  };

  const handleVerifyAdminOnly = async () => {
    if (verifyingAdmin || !adminKeyInput.trim()) return;
    setVerifyingAdmin(true);
    try {
      const ok = await authenticateAdmin(adminKeyInput);
      if (ok) {
        setAdminKeyInput('');
        openModal({ kind: 'globalRooms' });
      }
    } finally {
      setVerifyingAdmin(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (entering) return;

    const cleanRoom = sanitizeRoomParam(roomId);
    const cleanPass = roomPassword.trim();
    const cleanNick = nickname.trim();

    const nextErrors: typeof fieldErrors = {};
    if (!cleanNick) {
      nextErrors.nickname = '请填写你的游戏 ID';
    }
    const parsedElo = Number.parseInt(elo.trim(), 10);
    if (Number.isNaN(parsedElo) || parsedElo < 500 || parsedElo > 4000) {
      nextErrors.elo = '5E ELO 分数需在 500 ~ 4000 之间';
    }
    if (!cleanRoom) {
      nextErrors.roomId = '房间号需为 2~24 位字母、数字、短横线或下划线';
    }
    if (!passwordOptional && (cleanPass.length < 4 || cleanPass.length > 64)) {
      nextErrors.password = '房间密码长度需为 4~64 位';
    } else if (cleanPass && (cleanPass.length < 4 || cleanPass.length > 64)) {
      nextErrors.password = '房间密码长度需为 4~64 位';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      const firstMsg = nextErrors.nickname || nextErrors.elo || nextErrors.roomId || nextErrors.password;
      if (firstMsg) pushToast(firstMsg, 'error');
      return;
    }

    setFieldErrors({});
    await enterRoom({
      roomId: cleanRoom,
      password: cleanPass,
      nickname: cleanNick,
      avatarColor,
      avatarUrl,
      elo: clampClientElo(parsedElo, 2000),
      role,
      ...(adminKeyInput.trim() ? { adminKey: adminKeyInput.trim() } : {}),
      ...(usingAdminBypass ? { joinAsReferee } : {}),
      ...(inviteToken ? { inviteToken } : {})
    });
  };

  return (
    <section className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:py-10">
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
        {/* Left: Asymmetric Brand & Workflow Overview */}
        <div className="lg:col-span-5 space-y-6 lg:pt-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#ff5500]/35 bg-[#ff5500]/10 px-3 py-1 text-xs font-semibold text-[#ff884d]">
            <Lightning size={14} weight="fill" />
            <span>云端实时同步 · 服务端权威状态机</span>
          </div>

          <div className="space-y-3">
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-5xl leading-[1.08] [text-wrap:balance]">
              CS2 5v5 内战组织与 BO3/BO5 导播台
            </h1>
            <p className="max-w-[54ch] text-sm leading-relaxed text-slate-300 sm:text-base">
              输入房间号与密码即刻开局：群内双队长 5EPL 蛇形选人，无缝衔接到 Major 赛制 BO3 / BO5 七图 BP 与赛程导出。
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-1">
            <div className="esports-panel rounded-xl p-4 flex items-start gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 border border-sky-400/25">
                <UsersThree size={18} weight="bold" />
              </div>
              <div>
                <div className="font-display text-sm font-bold text-white">5EPL 蛇形选人</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  真随机抛硬币定先手，严格按 1-2-2-2-1 轮次与 30 秒倒计时选人，实时对比双队均分。
                </p>
              </div>
            </div>

            <div className="esports-panel rounded-xl p-4 flex items-start gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#ff5500]/15 text-[#ff7733] border border-[#ff5500]/25">
                <MapTrifold size={18} weight="bold" />
              </div>
              <div>
                <div className="font-display text-sm font-bold text-white">Major BO3 / BO5 地图 BP</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  支持 BO3 与 BO5 双赛制切换、自定义 7 图池与倒计时选图选边，一键导出公告文本与 JSON。
                </p>
              </div>
            </div>

            <div className="esports-panel rounded-xl p-4 flex items-start gap-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                <ShieldCheck size={18} weight="bold" />
              </div>
              <div>
                <div className="font-display text-sm font-bold text-white">防篡改角色权限</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  自动区分房主、队长 A/B、队员与观战席权限，刷新断线自动恢复原有槽位。
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Double-Bezel Matchroom Entry Card */}
        <div className="lg:col-span-7">
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-1.5 sm:p-2 shadow-[0_24px_60px_rgba(0,0,0,0.6)]">
            <div className="esports-panel-elevated rounded-[14px] overflow-hidden">
              <div className="flex items-center justify-between gap-4 border-b border-white/8 bg-[#12141b] px-5 py-4 sm:px-6">
                <div>
                  <h2 className="font-display text-lg font-bold tracking-wide text-white">
                    ENTER MATCHROOM
                  </h2>
                  <p className="font-mono-num mt-0.5 text-[11px] text-slate-400">
                    创建新房间或凭密码实时加入好友房间
                  </p>
                </div>
                <span className="font-display rounded-md border border-[#ff5500]/45 bg-[#ff5500]/14 px-2.5 py-1 text-xs font-bold text-[#ff884d]">
                  5V5 HUB
                </span>
              </div>

              <form onSubmit={(e) => void handleSubmit(e)} className="p-5 sm:p-6 space-y-5">
                {inviteToken && invitedMode ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-emerald-400/45 bg-emerald-500/12 px-4 py-3 text-xs leading-relaxed text-emerald-100">
                    <LinkSimple size={16} weight="bold" className="mt-0.5 shrink-0 text-emerald-300" />
                    <span>
                      你正在使用管理员定向直通邀请加入房间 <strong className="font-mono-num">#{roomId}</strong>
                      ，无需输入房间密码，填写你的游戏 ID 即可入座。
                    </span>
                  </div>
                ) : invitedMode ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-[#ff5500]/40 bg-[#ff5500]/12 px-4 py-3 text-xs leading-relaxed text-amber-100">
                    <Sparkle size={16} weight="fill" className="mt-0.5 shrink-0 text-[#ff7733]" />
                    <span>
                      你正在通过邀请链接加入房间 <strong className="font-mono-num">#{roomId}</strong>
                      ，请输入房主分享的密码并填写你的游戏 ID。
                    </span>
                  </div>
                ) : null}

                {/* Player Profile Panel */}
                <div className="rounded-xl border border-white/8 bg-[#0d0f15] p-4 space-y-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <Avatar
                      name={nickname || 'P'}
                      color={avatarColor}
                      avatarUrl={avatarUrl}
                      size="xl"
                    />
                    <div className="flex-1 min-w-[200px] space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <label className="inline-flex items-center gap-1.5 rounded-lg border border-white/14 bg-[#191c26] px-3 py-1.5 text-xs font-semibold text-slate-100 transition hover:border-white/25 hover:bg-[#212634] cursor-pointer">
                          <UploadSimple size={14} weight="bold" />
                          <span>上传头像</span>
                          <input
                            id="avatar-file-input"
                            type="file"
                            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                            onChange={(e) => void handleAvatarFile(e)}
                            className="sr-only"
                          />
                        </label>
                        {avatarUrl ? (
                          <button
                            type="button"
                            onClick={() => setAvatarUrl('')}
                            className="inline-flex items-center gap-1 text-xs font-medium text-rose-300 transition hover:text-rose-200 cursor-pointer"
                          >
                            <Trash size={13} weight="bold" />
                            <span>清除头像</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            支持 PNG/JPG/WebP，自动压缩裁剪
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {AVATAR_PRESETS.map((preset) => {
                          const selected = !avatarUrl && avatarColor === preset.color;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              title={preset.label}
                              aria-label={`选择徽章颜色 ${preset.label}`}
                              onClick={() => {
                                setAvatarColor(preset.color);
                                setAvatarUrl('');
                              }}
                              className={`h-6 w-6 rounded-md transition cursor-pointer ${getAvatarToneClass(
                                preset.color
                              )} ${
                                selected
                                  ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0d0f15] scale-110'
                                  : 'opacity-70 hover:opacity-100'
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="entry-nickname"
                      className="font-mono-num mb-1.5 block text-[11px] font-semibold tracking-wider text-slate-300"
                    >
                      PLAYER ID / 玩家昵称
                    </label>
                    <input
                      id="entry-nickname"
                      type="text"
                      required
                      maxLength={24}
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      placeholder="输入你的 CS2 游戏 ID"
                      className="w-full rounded-lg border border-white/12 bg-[#12141b] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-[#ff5500]"
                    />
                    {fieldErrors.nickname ? (
                      <p className="mt-1 text-xs text-rose-400">{fieldErrors.nickname}</p>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="entry-elo"
                        className="font-mono-num mb-1.5 block text-[11px] font-semibold tracking-wider text-slate-300"
                      >
                        5E ELO 分数（仅本人可改）
                      </label>
                      <input
                        id="entry-elo"
                        type="number"
                        min={500}
                        max={4000}
                        required
                        value={elo}
                        onChange={(e) => setElo(e.target.value)}
                        className="font-mono-num w-full rounded-lg border border-white/12 bg-[#12141b] px-3.5 py-2 text-sm text-white outline-none transition focus:border-[#ff5500]"
                      />
                      {fieldErrors.elo ? (
                        <p className="mt-1 text-xs text-rose-400">{fieldErrors.elo}</p>
                      ) : null}
                    </div>

                    <div>
                      <label
                        htmlFor="entry-role"
                        className="font-mono-num mb-1.5 block text-[11px] font-semibold tracking-wider text-slate-300"
                      >
                        擅长位置（自动记忆）
                      </label>
                      <select
                        id="entry-role"
                        value={role}
                        onChange={(e) => setRole(e.target.value)}
                        className="w-full rounded-lg border border-white/12 bg-[#12141b] px-3.5 py-2 text-sm text-white outline-none transition focus:border-[#ff5500]"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Room Credentials */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="entry-room-id"
                        className="font-mono-num text-[11px] font-semibold tracking-wider text-slate-300"
                      >
                        ROOM ID / 房间号
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setInvitedMode(false);
                          setInviteToken('');
                          setRoomId(generateRoomCode());
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#ff7733] transition hover:text-[#ff9966] cursor-pointer"
                      >
                        <DiceFive size={13} weight="bold" />
                        <span>随机房号</span>
                      </button>
                    </div>
                    <input
                      id="entry-room-id"
                      type="text"
                      required
                      maxLength={24}
                      value={roomId}
                      onChange={(e) => setRoomId(e.target.value.toUpperCase())}
                      placeholder="例如：CS2-A7K9M2"
                      className="font-mono-num w-full rounded-lg border border-white/12 bg-[#0d0f15] px-3.5 py-2.5 text-sm uppercase text-white placeholder-slate-500 outline-none transition focus:border-[#ff5500]"
                    />
                    {fieldErrors.roomId ? (
                      <p className="mt-1 text-xs text-rose-400">{fieldErrors.roomId}</p>
                    ) : null}
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="entry-room-pass"
                        className="font-mono-num text-[11px] font-semibold tracking-wider text-slate-300"
                      >
                        {passwordOptional ? 'PASSWORD / 房间密码 (可留空)' : 'PASSWORD / 房间密码'}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const pwd = generateRoomPassword();
                          setRoomPassword(pwd);
                          setShowPassword(true);
                          pushToast('已生成随机房间密码，建房后可一键复制群邀请', 'info');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#ff7733] transition hover:text-[#ff9966] cursor-pointer"
                      >
                        <DiceFive size={13} weight="bold" />
                        <span>随机密码</span>
                      </button>
                    </div>
                    <div className="flex overflow-hidden rounded-lg border border-white/12 bg-[#0d0f15] focus-within:border-[#ff5500] transition">
                      <input
                        id="entry-room-pass"
                        type={showPassword ? 'text' : 'password'}
                        required={!passwordOptional}
                        maxLength={64}
                        value={roomPassword}
                        onChange={(e) => setRoomPassword(e.target.value)}
                        placeholder={
                          inviteToken
                            ? '直通邀请免填密码'
                            : usingAdminBypass
                            ? '管理员模式可免填密码'
                            : '4~64 位密码'
                        }
                        className="font-mono-num min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? '隐藏密码' : '显示密码'}
                        className="inline-flex items-center gap-1 border-l border-white/10 bg-white/4 px-3 text-xs font-medium text-slate-300 transition hover:bg-white/8 hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeSlash size={15} /> : <Eye size={15} />}
                        <span>{showPassword ? '隐藏' : '显示'}</span>
                      </button>
                    </div>
                    {fieldErrors.password ? (
                      <p className="mt-1 text-xs text-rose-400">{fieldErrors.password}</p>
                    ) : null}
                  </div>
                </div>

                {/* Collapsible Admin / Referee Channel */}
                {adminEnabled ? (
                  <div className="rounded-xl border border-white/10 bg-[#0d0f15] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setAdminExpanded((prev) => !prev)}
                      className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-semibold text-slate-300 transition hover:bg-white/5 hover:text-white cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Key
                          size={14}
                          weight="bold"
                          className={isAdmin ? 'text-purple-400' : 'text-slate-400'}
                        />
                        <span>
                          {isAdmin
                            ? '管理员 / 超级裁判通道（已激活）'
                            : '管理员 / 裁判通道（可选，普通玩家无需展开）'}
                        </span>
                      </span>
                      {adminExpanded ? <CaretUp size={14} /> : <CaretDown size={14} />}
                    </button>

                    {adminExpanded ? (
                      <div className="border-t border-white/8 px-4 py-3.5 space-y-3">
                        {isAdmin ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-purple-400/40 bg-purple-500/12 px-3 py-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-200">
                              <ShieldCheck size={15} weight="fill" className="text-purple-300" />
                              <span>超级管理员会话已激活（可免房密空降任意房间）</span>
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openModal({ kind: 'globalRooms' })}
                                className="inline-flex items-center gap-1 rounded-md bg-purple-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-purple-500 cursor-pointer"
                              >
                                <GlobeHemisphereWest size={12} weight="bold" />
                                <span>全局房间大盘</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void logoutAdmin()}
                                className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/6 px-2 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                              >
                                <SignOut size={12} />
                                <span>退出</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex gap-2">
                              <div className="flex flex-1 overflow-hidden rounded-lg border border-white/12 bg-[#12141b] focus-within:border-purple-400">
                                <input
                                  id="entry-admin-key"
                                  type={showAdminKey ? 'text' : 'password'}
                                  maxLength={128}
                                  value={adminKeyInput}
                                  onChange={(e) => setAdminKeyInput(e.target.value)}
                                  placeholder="输入管理员密钥 ADMIN_KEY"
                                  className="font-mono-num min-w-0 flex-1 bg-transparent px-3 py-2 text-xs text-white placeholder-slate-500 outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowAdminKey((prev) => !prev)}
                                  aria-label={showAdminKey ? '隐藏管理员密钥' : '显示管理员密钥'}
                                  className="inline-flex items-center border-l border-white/10 bg-white/4 px-2.5 text-slate-400 hover:text-white cursor-pointer"
                                >
                                  {showAdminKey ? <EyeSlash size={14} /> : <Eye size={14} />}
                                </button>
                              </div>
                              <button
                                type="button"
                                disabled={verifyingAdmin || !adminKeyInput.trim()}
                                onClick={() => void handleVerifyAdminOnly()}
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-purple-400/45 bg-purple-500/18 px-3 py-2 text-xs font-bold text-purple-200 hover:bg-purple-500/35 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
                              >
                                <GlobeHemisphereWest size={13} weight="bold" />
                                <span>{verifyingAdmin ? '校验中...' : '打开控制台'}</span>
                              </button>
                            </div>
                          </div>
                        )}

                        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={joinAsReferee}
                            onChange={(e) => setJoinAsReferee(e.target.checked)}
                            className="h-3.5 w-3.5 accent-purple-500 cursor-pointer"
                          />
                          <span>以独立「超级裁判席」进房（不占用 10 人参赛席位，进房后可随时切换参战）</span>
                        </label>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <p className="text-xs leading-relaxed text-slate-400">
                  输入尚不存在的房间号将自动创建房间并成为房主/裁判；输入已有房间号及密码即可实时同步加入。
                </p>

                <button
                  type="submit"
                  disabled={entering}
                  className="font-display group flex w-full items-center justify-center gap-2 rounded-xl bg-[#ff5500] px-5 py-3.5 text-sm font-bold tracking-wider text-white shadow-[0_8px_24px_rgba(255,85,0,0.3)] transition hover:bg-[#ff6b22] active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                >
                  <span>
                    {entering
                      ? '正在连接服务器...'
                      : usingAdminBypass
                      ? '以管理员身份进入对局大厅'
                      : '进入对局大厅'}
                  </span>
                  <ArrowRight
                    size={16}
                    weight="bold"
                    className="transition-transform group-hover:translate-x-1"
                  />
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
