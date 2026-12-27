"""Pure Python deterministic curated Xiaohongshu fitness guide library and retriever.

Zero FastAPI, SQLAlchemy, network or implicit-clock dependencies (AGENTS.md §3.2).
"""

from __future__ import annotations

from dataclasses import dataclass

from app.engines.profile_constraints import GOAL_DISPLAY_NAMES, UserProfileInput
from app.schemas.enums import (
    ChronicInjuryKey,
    EquipmentKey,
    GuideSourceType,
    PlanExerciseCode,
    PrimaryGoal,
)
from app.schemas.plans import GuideSourceItem


@dataclass(frozen=True)
class CuratedXhsGuide:
    """Structured built-in Xiaohongshu-style fitness guide knowledge entry."""

    guide_id: str
    title: str
    author_style: str
    goal_tags: tuple[PrimaryGoal, ...]
    equipment_tags: tuple[EquipmentKey, ...]
    injury_safe_tags: tuple[ChronicInjuryKey, ...]
    keywords: tuple[str, ...]
    split_pattern: str
    excerpt: str
    key_takeaways: tuple[str, ...]
    pitfalls: tuple[str, ...]
    recommended_exercises: tuple[PlanExerciseCode, ...]


# ---------------------------------------------------------------------------
# 5.4 Built-in curated Xiaohongshu fitness guides & deterministic retriever
# ---------------------------------------------------------------------------


CURATED_XHS_GUIDES: tuple[CuratedXhsGuide, ...] = (
    CuratedXhsGuide(
        guide_id="xhs_curated_01",
        title="无跑跳不伤膝！居家徒手全身燃脂循环周计划",
        author_style="小红书体能教练笔记 · 零器械护膝燃脂",
        goal_tags=(PrimaryGoal.FAT_LOSS,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(ChronicInjuryKey.KNEE,),
        keywords=("减脂", "燃脂", "膝盖", "不伤膝", "无跑跳", "无器械", "徒手", "15分钟", "新手"),
        split_pattern="上肢推举控制 + 臀核低冲击循环 + 动态恢复",
        excerpt=(
            "膝盖敏感也能居家高效掉秤：去掉开合跳与高冲击深蹲，用仰卧臀桥、标准俯卧撑、"
            "平板支撑与鸟狗式构建 20-30 分钟代谢循环，练一休一避免关节积劳。"
        ),
        key_takeaways=(
            "采用低膝压复合循环维持心率，避免跑跳冲击半月板",
            "组间休息控制在 45 秒以内，兼顾心肺消耗与动作标准度",
            "每周保留 2-3 天主动拉伸与恢复日，防止疲劳堆积",
        ),
        pitfalls=(
            "膝盖不适期切忌强行做深度箭步蹲或高速跳蹲",
            "不要盲目拉长单次时长，动作变形后应立即降组减量",
        ),
        recommended_exercises=(
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.PUSHUP,
            PlanExerciseCode.PLANK,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_02",
        title="居家高效燃脂塑形周课表：全身复合动作间歇分化",
        author_style="小红书燃脂打卡热帖 · 复合代谢流",
        goal_tags=(PrimaryGoal.FAT_LOSS,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.DUMBBELLS),
        injury_safe_tags=(),
        keywords=("减脂", "燃脂", "塑形", "掉秤", "全身", "深蹲", "俯卧撑", "哑铃"),
        split_pattern="下肢代谢循环 / 上肢推拉循环 / 核心间歇分化",
        excerpt=(
            "优先把深蹲、俯卧撑、弓箭步蹲等大肌群多关节动作排在体力充沛的前半段，"
            "配合平板支撑与哑铃弯举拉高整体能量消耗，每周 4 练高效刷脂。"
        ),
        key_takeaways=(
            "大肌群多关节动作优先安排，提升单次训练能量消耗效率",
            "下肢与上肢隔日交替排布，给肌群至少 48 小时恢复窗口",
            "训练末尾保留 5-8 分钟全身动态拉伸，减轻次日酸痛",
        ),
        pitfalls=(
            "连续两天高容量练腿极易引发股四头肌过劳和代偿弓背",
            "追求速度而忽略离心控制会显著降低动作质量分",
        ),
        recommended_exercises=(
            PlanExerciseCode.SQUAT,
            PlanExerciseCode.PUSHUP,
            PlanExerciseCode.LUNGE,
            PlanExerciseCode.BICEP_CURL,
            PlanExerciseCode.PLANK,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_03",
        title="居家哑铃+弹力带增肌4分化：推/拉/腿/核心精准渐进",
        author_style="小红书力量训练干货 · 家庭器械增肌",
        goal_tags=(PrimaryGoal.MUSCLE_GAIN,),
        equipment_tags=(
            EquipmentKey.BODYWEIGHT,
            EquipmentKey.DUMBBELLS,
            EquipmentKey.RESISTANCE_BAND,
        ),
        injury_safe_tags=(),
        keywords=("增肌", "力量", "哑铃", "弹力带", "推拉腿", "塑形", "增重", "线条"),
        split_pattern="推类上肢 / 拉类上肢 / 下肢力量 / 核心巩固 4 分化",
        excerpt=(
            "仅靠一对哑铃和弹力带也能完成标准推拉腿分化：推日专注俯卧撑与过头推举，"
            "拉日强化弹力带划船与哑铃弯举，腿日深蹲配箭步蹲与臀桥，循序渐进。"
        ),
        key_takeaways=(
            "推/拉/腿明确分化，让每块目标肌群获得充分刺激与 72h 恢复",
            "每个主动作保持 3-4 组标准全程幅度，拒绝借力晃动",
            "下放离心阶段控制 2 秒，放大肌肥大机械张力",
        ),
        pitfalls=(
            "哑铃弯举切忌甩腰抬肘借力，宁降重量保标准",
            "过头推举时核心不收紧会导致腰椎反弓代偿",
        ),
        recommended_exercises=(
            PlanExerciseCode.SQUAT,
            PlanExerciseCode.PUSHUP,
            PlanExerciseCode.SHOULDER_PRESS,
            PlanExerciseCode.BAND_ROW,
            PlanExerciseCode.BICEP_CURL,
            PlanExerciseCode.GLUTE_BRIDGE,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_04",
        title="零器械徒手增肌指南：高张力离心控制周训练表",
        author_style="小红书自重力量博主 · 徒手渐进负荷",
        goal_tags=(PrimaryGoal.MUSCLE_GAIN,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(),
        keywords=("增肌", "徒手", "无器械", "自重", "深蹲", "俯卧撑", "臀桥", "新手"),
        split_pattern="下肢自重力量 / 上肢推力强化 / 臀核控制 交替分化",
        excerpt=(
            "没有哑铃也能通过放慢离心节奏和顶峰停顿实现肌肉维度增长："
            "深蹲、标准俯卧撑、弓箭步蹲、仰卧臀桥搭配平板支撑，稳定进阶。"
        ),
        key_takeaways=(
            "自重增肌的核心在于全程幅度达标与 2 秒慢速离心下放",
            "上下肢交替训练避免局部连续过载",
            "配合视觉纠偏监控每组最后几次动作不走形",
        ),
        pitfalls=(
            "俯卧撑塌腰或深蹲半程都会大幅削弱目标肌群有效刺激",
            "切忌每天练同一肌群，肌肉是在休息恢复期生长的",
        ),
        recommended_exercises=(
            PlanExerciseCode.SQUAT,
            PlanExerciseCode.PUSHUP,
            PlanExerciseCode.LUNGE,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.PLANK,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_05",
        title="打工族体态急救！7天改善圆肩驼背与骨盆前倾",
        author_style="小红书体态康复笔记 · 久坐办公救星",
        goal_tags=(PrimaryGoal.POSTURE_CORRECTION,),
        equipment_tags=(
            EquipmentKey.BODYWEIGHT,
            EquipmentKey.RESISTANCE_BAND,
            EquipmentKey.YOGA_MAT,
        ),
        injury_safe_tags=(ChronicInjuryKey.KNEE, ChronicInjuryKey.LOWER_BACK),
        keywords=("圆肩", "驼背", "体态", "开肩", "背薄", "久坐", "骨盆前倾", "弹力带", "上背"),
        split_pattern="上背拉链唤醒 + 臀核骨盆复位 + 胸肩动态开合",
        excerpt=(
            "久坐伏案容易胸肌紧张、上背与臀肌无力：以弹力带划船激活中下斜方肌，"
            "仰卧臀桥与鸟狗式稳定骨盆中立，搭配动态拉伸彻底打开紧绷前链。"
        ),
        key_takeaways=(
            "先放松紧张胸肩与髋屈肌，再强化薄弱上背与臀大肌",
            "弹力带划船顶峰收紧肩胛骨 1 秒，显著改善含胸圆肩",
            "鸟狗式与仰卧臀桥对膝盖和下背温和友好，适合长期坚持",
        ),
        pitfalls=(
            "体态改善期避免大负荷猛拉或耸肩代偿",
            "不要只做拉伸不练力量，弱肌群不激活体态很快反弹",
        ),
        recommended_exercises=(
            PlanExerciseCode.BAND_ROW,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_06",
        title="纯徒手零伤痛体态唤醒：无肩压无膝压居家舒展周表",
        author_style="小红书温和体态博主 · 三关节友好方案",
        goal_tags=(PrimaryGoal.POSTURE_CORRECTION, PrimaryGoal.RECOVERY_WELLNESS),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(
            ChronicInjuryKey.KNEE,
            ChronicInjuryKey.SHOULDER,
            ChronicInjuryKey.LOWER_BACK,
        ),
        keywords=("体态", "圆肩", "驼背", "无器械", "徒手", "膝盖", "肩膀", "腰疼", "护腰", "新手"),
        split_pattern="臀桥骨盆激活 + 鸟狗式脊柱控制 + 动态拉伸舒展",
        excerpt=(
            "同时存在膝盖、肩部或下背不适时的居家体态方案：全程在瑜伽垫完成，"
            "避开高膝压深蹲与过头推举，用仰卧臀桥、鸟狗式、站姿提踵与动态拉伸稳步改善体态。"
        ),
        key_takeaways=(
            "严格规避高膝压、高肩压与高腰椎剪切负荷动作",
            "每次动作注重呼吸协同与脊柱中立位控制",
            "适合零基础或久坐酸痛人群作为 15-30 分钟日常习惯",
        ),
        pitfalls=(
            "仰卧臀桥顶髋时切忌过度顶腰导致下背挤压",
            "肩部不适期禁止勉强撑起标准俯卧撑或过头推举",
        ),
        recommended_exercises=(
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.CALF_RAISE,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_07",
        title="居家马甲线与深层核心稳定计划：拒绝借力代偿",
        author_style="小红书马甲线打卡热帖 · 核心雕刻",
        goal_tags=(PrimaryGoal.CORE_STRENGTH,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(ChronicInjuryKey.KNEE, ChronicInjuryKey.SHOULDER),
        keywords=(
            "马甲线",
            "核心",
            "腹肌",
            "平板支撑",
            "臀桥",
            "鸟狗式",
            "无器械",
            "徒手",
            "15分钟",
        ),
        split_pattern="静态抗伸展核心 / 动态抗旋转稳定 / 臀核协同分化",
        excerpt=(
            "真正练出紧致马甲线不靠猛做仰卧起坐伤腰，而是用平板支撑、鸟狗式核心控制"
            "与仰卧臀桥全面激活腹横肌与骨盆底肌，单次 15-25 分钟精准高效。"
        ),
        key_takeaways=(
            "核心训练重质量不重盲目堆时长，保持骨盆微后倾不塌腰",
            "静态支撑与动态对侧伸展结合，全面提升躯干抗旋转能力",
            "无器械瑜伽垫即可完成，零膝压零高肩压负担",
        ),
        pitfalls=(
            "平板支撑塌腰会把压力全部转移到腰椎而非腹部",
            "憋气硬撑会导致头晕与代偿，全程保持均匀呼气收肋",
        ),
        recommended_exercises=(
            PlanExerciseCode.PLANK,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_08",
        title="护腰核心强化攻略：下背僵硬人群专属脊柱稳定方案",
        author_style="小红书物理治疗师科普 · 护腰核心",
        goal_tags=(PrimaryGoal.CORE_STRENGTH,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(
            ChronicInjuryKey.LOWER_BACK,
            ChronicInjuryKey.KNEE,
            ChronicInjuryKey.SHOULDER,
        ),
        keywords=("核心", "护腰", "下背", "腰疼", "僵硬", "鸟狗式", "臀桥", "徒手", "无器械"),
        split_pattern="鸟狗式神经激活 + 仰卧臀桥臀部代偿解放 + 温和拉伸",
        excerpt=(
            "下背发紧时应暂停平板支撑与大角度前倾深蹲，改用鸟狗式核心控制与仰卧臀桥"
            "温和强化核心与臀部，把腰椎压力重新分摊给深层稳定肌群。"
        ),
        key_takeaways=(
            "下背僵硬阶段优先选择低腰椎剪切力的四点跪姿与仰卧动作",
            "强化臀大肌可显著减轻日常站立和弯腰时的下背代偿",
            "每组动作慢起慢落，出现刺痛立即停止并切换动态拉伸",
        ),
        pitfalls=(
            "腰背发紧时硬撑长时平板或做深蹲极易加重竖脊肌痉挛",
            "鸟狗式抬腿过高会导致腰椎塌陷，保持躯干平直即可",
        ),
        recommended_exercises=(
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.CALF_RAISE,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_09",
        title="高疲劳周期主动恢复指南：低负荷激活+全身动态拉伸",
        author_style="小红书科学减载笔记 · 过劳修复",
        goal_tags=(PrimaryGoal.RECOVERY_WELLNESS,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(
            ChronicInjuryKey.KNEE,
            ChronicInjuryKey.SHOULDER,
            ChronicInjuryKey.LOWER_BACK,
        ),
        keywords=("恢复", "拉伸", "过劳", "减载", "放松", "睡眠", "压力", "无器械", "15分钟"),
        split_pattern="低负荷臀核唤醒 + 关节灵活度流动 + 充分休息日",
        excerpt=(
            "连续高强度训练或熬夜状态低迷时，主动恢复比硬扛大重量更有价值："
            "15-20 分钟动态拉伸搭配轻负荷臀桥与鸟狗式，加速乳酸代谢与神经恢复。"
        ),
        key_takeaways=(
            "过劳与睡眠不足周期将训练量果断下调 30% 以上，优先恢复准备度",
            "利用动态拉伸与低冲击激活促进局部血流，缩短红区肌群恢复时长",
            "保证每周 3-4 天充分睡眠与休息日，为下一周期突破蓄力",
        ),
        pitfalls=(
            "肌群处于 70+ 红区高疲劳状态继续堆容量会显著放大受伤风险",
            "不要用报复性加练弥补睡眠不足导致的掉分",
        ),
        recommended_exercises=(
            PlanExerciseCode.DYNAMIC_STRETCH,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.CALF_RAISE,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_10",
        title="居家翘臀不粗腿+马甲线双修：零膝压臀桥与核心分化",
        author_style="小红书塑形人气攻略 · 臀核专线",
        goal_tags=(PrimaryGoal.FAT_LOSS, PrimaryGoal.CORE_STRENGTH),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(ChronicInjuryKey.KNEE, ChronicInjuryKey.SHOULDER),
        keywords=("翘臀", "马甲线", "减脂", "塑形", "臀桥", "不粗腿", "膝盖", "徒手", "无器械"),
        split_pattern="臀部孤立激活 / 核心收紧 / 低冲击循环 交替排布",
        excerpt=(
            "想要练臀不粗前侧大腿且保护膝盖？以仰卧臀桥为主轴，配合鸟狗式、平板支撑"
            "与站姿提踵精细雕刻下肢线条，全程无高膝压深蹲也能高效塑形。"
        ),
        key_takeaways=(
            "仰卧臀桥顶峰夹臀停顿 1 秒，精准募集臀大肌减少股四头肌代偿",
            "每次下放臀部充分接近地面再顶起，确保全程动作幅度",
            "臀部与核心隔日穿插，线条塑形与燃脂同步推进",
        ),
        pitfalls=(
            "臀桥半程高频弹震既练不到臀又容易引起下背发酸",
            "忽略小腿与髋部拉伸会让下肢视觉显得僵硬紧绷",
        ),
        recommended_exercises=(
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.PLANK,
            PlanExerciseCode.CALF_RAISE,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_11",
        title="肩部不适期也能练的力量维持周计划：护肩推拉替代方案",
        author_style="小红书护肩力量指南 · 伤病期不停练",
        goal_tags=(PrimaryGoal.MUSCLE_GAIN, PrimaryGoal.FAT_LOSS),
        equipment_tags=(
            EquipmentKey.BODYWEIGHT,
            EquipmentKey.DUMBBELLS,
            EquipmentKey.RESISTANCE_BAND,
        ),
        injury_safe_tags=(ChronicInjuryKey.SHOULDER,),
        keywords=("增肌", "肩膀", "肩部", "护肩", "哑铃", "弹力带", "臀腿", "力量", "手臂"),
        split_pattern="下肢力量主导 / 护肩拉类与二头 / 核心稳态 分化",
        excerpt=(
            "肩峰撞击或肩部不适期暂停所有过头推举与俯卧撑，改为深蹲、仰卧臀桥、"
            "弹力带划船与哑铃弯举维持全身肌肉量，安全渡过肩部敏感期。"
        ),
        key_takeaways=(
            "肩部不适期 100% 规避过头推举与胸肩推类动作，防止肌腱反复刺激",
            "通过下肢复合训练与温和水平拉类维持高水平力量输出",
            "哑铃弯举时大臂贴紧身体两侧，零肩关节前移代偿",
        ),
        pitfalls=(
            "肩痛期间做俯卧撑或扶墙俯卧撑仍会压迫肩袖前束",
            "弹力带划船切忌耸肩，保持沉肩向后夹背",
        ),
        recommended_exercises=(
            PlanExerciseCode.SQUAT,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.BAND_ROW,
            PlanExerciseCode.BICEP_CURL,
            PlanExerciseCode.BIRD_DOG,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_12",
        title="久坐肩颈僵硬放松+弹力带轻阻力唤醒周方案",
        author_style="小红书轻运动打卡 · 办公室舒展",
        goal_tags=(PrimaryGoal.RECOVERY_WELLNESS, PrimaryGoal.POSTURE_CORRECTION),
        equipment_tags=(
            EquipmentKey.BODYWEIGHT,
            EquipmentKey.RESISTANCE_BAND,
            EquipmentKey.YOGA_MAT,
        ),
        injury_safe_tags=(ChronicInjuryKey.KNEE, ChronicInjuryKey.LOWER_BACK),
        keywords=("拉伸", "放松", "肩颈", "久坐", "恢复", "体态", "弹力带", "15分钟", "新手"),
        split_pattern="弹力带背肌唤醒 + 臀核温和激活 + 全身动态拉伸",
        excerpt=(
            "下班疲惫不想大汗淋漓？15-20 分钟弹力带划船配鸟狗式和动态拉伸，"
            "松解肩颈斜方肌紧张同时重建背部发力感，轻松养成周更运动习惯。"
        ),
        key_takeaways=(
            "轻阻力高控制次数更适合缓解久坐后的肩颈僵硬",
            "搭配呼吸节律完成全身动态拉伸，显著提升晚间睡眠质量",
            "零膝压零高腰压设计，恢复日也能安心执行",
        ),
        pitfalls=(
            "拉伸动作切忌暴力弹振，保持柔和可控的活动范围",
            "弹力带阻力过大会引发斜方肌上束代偿发紧",
        ),
        recommended_exercises=(
            PlanExerciseCode.BAND_ROW,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
)


def match_curated_guides(
    profile: UserProfileInput,
    custom_goal_input: str | None = None,
    *,
    top_k: int = 3,
) -> list[CuratedXhsGuide]:
    """Deterministically rank built-in Xiaohongshu guides per docs/04 §5.4 scoring rules."""
    if top_k <= 0:
        return []

    user_equipment = set(profile.available_equipment)
    user_injuries = set(profile.chronic_injuries)
    is_bodyweight_only = (
        EquipmentKey.DUMBBELLS not in user_equipment
        and EquipmentKey.RESISTANCE_BAND not in user_equipment
    )
    query_blob = f"{custom_goal_input or ''} {profile.custom_goal_note or ''}".lower()

    scored: list[tuple[int, str, CuratedXhsGuide]] = []
    for guide in CURATED_XHS_GUIDES:
        score = 0

        # 1. Primary goal match (+40)
        if profile.primary_goal in guide.goal_tags:
            score += 40

        # 2. Equipment compatibility match (+25)
        guide_req_eq = {
            eq
            for eq in guide.equipment_tags
            if eq in (EquipmentKey.DUMBBELLS, EquipmentKey.RESISTANCE_BAND)
        }
        if is_bodyweight_only:
            if not guide_req_eq:
                score += 25
        else:
            if guide_req_eq and guide_req_eq.issubset(user_equipment):
                score += 25
            elif not guide_req_eq:
                score += 10

        # 3. Chronic injury safety match (+25 full / +12 partial)
        if user_injuries:
            safe_set = set(guide.injury_safe_tags)
            if user_injuries.issubset(safe_set):
                score += 25
            elif user_injuries & safe_set:
                score += 12

        # 4. Custom goal keyword hits (+10 each, capped at +30)
        kw_bonus = 0
        for kw in guide.keywords:
            if kw.lower() in query_blob:
                kw_bonus += 10
                if kw_bonus >= 30:
                    kw_bonus = 30
                    break
        score += kw_bonus

        scored.append((score, guide.guide_id, guide))

    scored.sort(key=lambda item: (-item[0], item[1]))
    return [item[2] for item in scored[:top_k]]


def curated_guide_to_source_item(guide: CuratedXhsGuide) -> GuideSourceItem:
    """Convert a built-in CuratedXhsGuide into an OpenAPI GuideSourceItem DTO."""
    return GuideSourceItem(
        guide_id=guide.guide_id,
        title=guide.title,
        source_type=GuideSourceType.CURATED_FALLBACK,
        url=None,
        author_label=guide.author_style,
        excerpt=guide.excerpt,
        key_points=list(guide.key_takeaways),
    )


def build_xhs_search_query(
    profile: UserProfileInput,
    custom_goal_input: str | None = None,
) -> str:
    """Construct a deterministic Xiaohongshu search query from profile and optional custom goal."""
    parts: list[str] = ["小红书", "居家健身", GOAL_DISPLAY_NAMES[profile.primary_goal], "周计划"]

    equipment = set(profile.available_equipment)
    if (
        EquipmentKey.DUMBBELLS not in equipment
        and EquipmentKey.RESISTANCE_BAND not in equipment
    ):
        parts.append("无器械徒手")
    else:
        if EquipmentKey.DUMBBELLS in equipment:
            parts.append("哑铃")
        if EquipmentKey.RESISTANCE_BAND in equipment:
            parts.append("弹力带")

    injuries = set(profile.chronic_injuries)
    if ChronicInjuryKey.KNEE in injuries:
        parts.append("不伤膝")
    if ChronicInjuryKey.SHOULDER in injuries:
        parts.append("护肩")
    if ChronicInjuryKey.LOWER_BACK in injuries:
        parts.append("护腰")

    note = (custom_goal_input or profile.custom_goal_note or "").strip()
    if note:
        parts.append(note[:40])

    return " ".join(parts)
