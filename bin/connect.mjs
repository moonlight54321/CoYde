#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {connector} from '../lib/connect.mjs'

try {
  const {values}=parseArgs({options:{
    client:{type:'string'},port:{type:'string',default:'43173'},
    'allow-run':{type:'boolean'},session:{type:'boolean'},help:{type:'boolean',short:'h'}
  }})
  if(values.help) {
    console.log('node bin/connect.mjs [--port 43173] [--client codex|zcode] [--allow-run [--session]]\n输出本机 MCP 配置，不修改客户端文件。默认只生成查询和创建草稿的配置。')
  } else {
    if(!/^\d+$/.test(values.port))throw new Error('端口格式无效')
    const config=connector({port:Number(values.port),allowRun:values['allow-run'],session:values.session})
    if(values.client!==undefined&&!Object.hasOwn(config,values.client))throw new Error('请指定 codex 或 zcode')
    if(values.client)console.log(config[values.client])
    else console.log('Codex · config.toml\n\n'+config.codex+'\n\nZCode · MCP · JSON\n\n'+config.zcode)
  }
} catch (e){
  console.error('CoYde · '+e.message)
  process.exitCode=1
}
