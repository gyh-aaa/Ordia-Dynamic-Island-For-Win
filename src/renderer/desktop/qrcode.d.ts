declare module 'qrcode' {
  const qr:{toDataURL(text:string,options:{width:number}):Promise<string>};
  export default qr;
}
