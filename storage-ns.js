/* Separate browser storage for each app directory on the shared origin. */
(function(root){
'use strict';
var path=(root.location&&root.location.pathname)||'/';
var dir=path.slice(0,path.lastIndexOf('/')+1)||'/';
var prefix='xlb@'+dir+'::';
var marker=prefix+'#migrated-v1';

function owned(k){return k!=null&&((k.indexOf('xlb:')===0&&k!=='xlb:genPw')||k==='clbRadioStreamUrl')}
function clean(k,v){
 if(k!=='xlb:gen'||v==null)return v;
 try{
   var o=JSON.parse(v);
   if(o&&typeof o==='object'&&!Array.isArray(o)&&Object.prototype.hasOwnProperty.call(o,'base')){
     delete o.base;
     return JSON.stringify(o);
   }
 }catch(e){}
 return v;
}
function wrap(name){
 var failed=[];
 function raw(){return root[name==='local'?'localStorage':'sessionStorage']}
 function pending(s){
   var m=s.getItem(marker);
   if(m&&m.charAt(0)==='['){try{return JSON.parse(m)}catch(e){}}
   return failed.slice();
 }
 function migrate(){
   var s=raw(),i,k,keys=[];
   var existing=s.getItem(prefix+'xlb:gen');
   if(existing!==null){
     var cleaned=clean('xlb:gen',existing);
     if(cleaned!==existing)try{s.setItem(prefix+'xlb:gen',cleaned)}catch(e){}
   }
   if(s.getItem(marker)!==null)return;
   for(i=0;i<s.length;i++){k=s.key(i);if(owned(k))keys.push(k)}
   for(i=0;i<keys.length;i++){
     k=keys[i];
     try{
       if(s.getItem(prefix+k)===null){
         var v=s.getItem(k);
         if(v!==null)s.setItem(prefix+k,clean(k,v));
       }
     }catch(e){failed.push(k)}
   }
   try{s.setItem(marker,failed.length?JSON.stringify(failed):'1')}catch(e){}
 }
 function forget(s,k){
   var f=pending(s),i=f.indexOf(k);
   if(i<0)return;
   f.splice(i,1);
   s.setItem(marker,f.length?JSON.stringify(f):'1');
   failed=f;
 }
 try{migrate()}catch(e){}
 return {
   getItem:function(k){
     k=String(k);var s=raw(),v=s.getItem(prefix+k);
     if(v===null&&owned(k)&&pending(s).indexOf(k)>=0){
       v=clean(k,s.getItem(k));
       if(v!==null)try{s.setItem(prefix+k,v);forget(s,k)}catch(e){}
     }
     return clean(k,v);
   },
   setItem:function(k,v){
     k=String(k);var s=raw();
     s.setItem(prefix+k,clean(k,String(v)));
     try{forget(s,k)}catch(e){}
   },
   removeItem:function(k){
     k=String(k);var s=raw();
     forget(s,k);
     s.removeItem(prefix+k);
   }
 };
}
root.XLBStorage={prefix:prefix,local:wrap('local'),session:wrap('session')};
})(window);
