import {buildChatContext, chatParameters} from './shared/chat-request.js';

export function createChatChannel({network, config, prompt}) {
  return async (body, signal) => {
    const {externalReply, ...input} = body;
    const provider = config();
    if (provider.channel !== 'custom') return network('/api/chat', input, signal);
    if (!provider.ready) throw Error('请先保存自定义 API 地址和模型');
    const {parameters, messages} = chatParameters(buildChatContext(input, await prompt()), {...provider, temperature:.8});
    for (let pass=0; pass<2; pass++) {
      signal.throwIfAborted();
      const {content} = await network('/local-api/chat', parameters, signal);
      try { return await network('/api/chat', {...input, externalReply:content}, signal); }
      catch (error) {
        signal.throwIfAborted();
        if (pass || error.code !== 'chat_invalid_protocol') throw error;
        messages.push({role:'assistant',content}, {role:'user',content:'上条回复未通过应用协议校验。请按设定重新生成完整严格 JSON，台词、对应分段、兴趣状态与表情控制均遵守字段和范围；分段拼接须与完整文本一致。保留本轮工具权限限制，不添加任何新字段。'});
      }
    }
  };
}
